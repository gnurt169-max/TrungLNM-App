import fs from 'node:fs/promises';
import { Type } from '@google/genai';
import {
  appendCourseChunks,
  getCourseById,
  readCourseChunks,
  updateDocumentInCourse,
  updateJob,
  updateQuizAttempt,
} from './db';
import {
  scoreBm25Chunks,
  vectorizeText768,
  vectorizeTexts768,
} from './fastVectorizer';
import {
  EMBEDDING_DIMENSION,
  chunkText,
  extractTextFromBuffer,
  generateWithRetryAndFallback,
  getPineconeIndex,
  sleep,
} from './rag';
import type {
  ApiConfig,
  QuizDifficulty,
  QuizQuestion,
  StoredCourseChunk,
} from './types';

export interface DocumentJobTask {
  jobId: string;
  courseId: string;
  namespace: string;
  docId: string;
  fileName: string;
  tempFilePath: string;
  apiConfig: ApiConfig;
}

export interface QuizJobTask {
  jobId: string;
  attemptId: string;
  courseId: string;
  count: number;
  difficulty: QuizDifficulty;
  topic: string;
  coverAllDocs: boolean;
  apiConfig: ApiConfig;
}

interface ContextChunk {
  id: string;
  text: string;
  fileName: string;
  chunkIndex: number;
}

interface FileQuota {
  fileName: string;
  count: number;
}

const globalForQueue = globalThis as unknown as {
  __uploadWorkerChain?: Promise<void>;
};

function getUploadChain(): Promise<void> {
  if (!globalForQueue.__uploadWorkerChain) {
    globalForQueue.__uploadWorkerChain = Promise.resolve();
  }
  return globalForQueue.__uploadWorkerChain;
}

export function enqueueDocumentProcessing(task: DocumentJobTask): void {
  const next = getUploadChain().then(() => processDocumentInBackground(task));
  globalForQueue.__uploadWorkerChain = next.catch(() => {});
}

export async function processDocumentInBackground(
  task: DocumentJobTask
): Promise<void> {
  const { jobId, courseId, namespace, docId, fileName, tempFilePath, apiConfig } =
    task;

  const setProgress = async (
    progress: number,
    statusText: string,
    extra?: { chunkCount?: number; currentCount?: number; totalCount?: number }
  ) => {
    const clamped = Math.min(Math.max(Math.round(progress), 0), 100);
    await Promise.all([
      updateDocumentInCourse(courseId, docId, {
        status: 'processing',
        progress: clamped,
        statusText,
        errorMessage: undefined,
        ...(extra?.chunkCount !== undefined
          ? { chunkCount: extra.chunkCount }
          : {}),
      }),
      updateJob(jobId, {
        status: 'processing',
        progress: clamped,
        statusText,
        error: undefined,
        ...(extra?.currentCount !== undefined
          ? { currentCount: extra.currentCount }
          : {}),
        ...(extra?.totalCount !== undefined
          ? { totalCount: extra.totalCount }
          : {}),
      }),
    ]);
  };

  try {
    await setProgress(5, `Đang đọc file "${fileName}"...`);
    const buffer = await fs.readFile(tempFilePath);
    const rawText = await extractTextFromBuffer(buffer, fileName);

    if (!rawText || rawText.trim().length < 20) {
      throw new Error(
        `File "${fileName}" không có nội dung văn bản đọc được (có thể là PDF scan ảnh).`
      );
    }

    await setProgress(20, `Đang chia nhỏ nội dung "${fileName}"...`);
    const chunks = chunkText(rawText, 1500, 200);
    if (chunks.length === 0) {
      throw new Error(`Không thể tách đoạn văn bản từ "${fileName}".`);
    }

    await setProgress(
      35,
      `Đang tạo vector BM25/768d siêu tốc (${chunks.length} đoạn)...`,
      {
        chunkCount: chunks.length,
        currentCount: 0,
        totalCount: chunks.length,
      }
    );

    const vectors = vectorizeTexts768(chunks);
    const docKey = crypto.randomUUID().slice(0, 8);

    const storedChunks: StoredCourseChunk[] = chunks.map((chunk, idx) => ({
      id: `${courseId}_${docKey}_chunk_${idx}`,
      courseId,
      fileName,
      chunkIndex: idx,
      text: chunk,
    }));

    // Save chunks locally for instant BM25 retrieval (<5ms)
    await appendCourseChunks(courseId, fileName, storedChunks);

    await setProgress(
      50,
      `Đang đồng bộ ${chunks.length} vector lên Pinecone (200/lô)...`,
      {
        currentCount: 0,
        totalCount: chunks.length,
      }
    );

    const index = getPineconeIndex(
      apiConfig.pineconeKey,
      apiConfig.pineconeIndex,
      namespace
    );
    const records = storedChunks.map((sc, idx) => ({
      id: sc.id,
      values: vectors[idx],
      metadata: {
        courseId: sc.courseId,
        fileName: sc.fileName,
        chunkIndex: sc.chunkIndex,
        text: sc.text,
      },
    }));

    // Upsert in large batches of 200 vectors
    const upsertBatchSize = 200;
    for (let i = 0; i < records.length; i += upsertBatchSize) {
      const batch = records.slice(i, i + upsertBatchSize);
      await index.upsert({ records: batch });
      const doneCount = Math.min(i + batch.length, records.length);
      const pct = 50 + Math.round((doneCount / records.length) * 48);
      await setProgress(
        pct,
        `Đang lưu Pinecone (${doneCount}/${records.length} vector)...`,
        {
          currentCount: doneCount,
          totalCount: records.length,
        }
      );
    }

    // Delete temporary uploaded file after successful indexing
    await fs.unlink(tempFilePath).catch(() => {});

    await Promise.all([
      updateDocumentInCourse(courseId, docId, {
        status: 'indexed',
        progress: 100,
        chunkCount: chunks.length,
        statusText: 'Đã sẵn sàng',
        errorMessage: undefined,
        tempFilePath: undefined,
      }),
      updateJob(jobId, {
        status: 'completed',
        progress: 100,
        statusText: `Hoàn tất (${chunks.length} đoạn kiến thức)`,
        currentCount: chunks.length,
        totalCount: chunks.length,
        error: undefined,
      }),
    ]);
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : 'Lỗi không xác định khi xử lý file.';

    await Promise.all([
      updateDocumentInCourse(courseId, docId, {
        status: 'error',
        statusText: 'Xử lý thất bại',
        errorMessage,
      }),
      updateJob(jobId, {
        status: 'error',
        statusText: errorMessage,
        error: errorMessage,
      }),
    ]);
  }
}

// --- Background Quiz Generation Worker (Multi-File Quota + Pinecone Fallback) ---

function createRandomUnitVector(dim: number): number[] {
  const vec = Array.from({ length: dim }, () => Math.random() * 2 - 1);
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sampleRandomItems<T>(items: T[], maxCount: number): T[] {
  if (items.length <= maxCount) return [...items];
  return shuffleArray(items).slice(0, maxCount);
}

function allocateFileQuotas(fileNames: string[], totalCount: number): FileQuota[] {
  if (fileNames.length === 0 || totalCount <= 0) return [];
  const shuffled = shuffleArray(fileNames);
  const base = Math.floor(totalCount / shuffled.length);
  const remainder = totalCount % shuffled.length;

  return shuffled
    .map((fileName, idx) => ({
      fileName,
      count: base + (idx < remainder ? 1 : 0),
    }))
    .filter((q) => q.count > 0);
}

function buildFileBatches(
  quotas: FileQuota[],
  maxBatchQuestions = 14
): FileQuota[][] {
  // Split any single file quota larger than maxBatchQuestions into smaller slices
  const slices: FileQuota[] = [];
  for (const q of quotas) {
    let rem = q.count;
    while (rem > 0) {
      const take = Math.min(rem, maxBatchQuestions);
      slices.push({ fileName: q.fileName, count: take });
      rem -= take;
    }
  }

  // Group 2-3 files per batch up to maxBatchQuestions
  const batches: FileQuota[][] = [];
  let currentBatch: FileQuota[] = [];
  let currentTotal = 0;

  for (const slice of slices) {
    if (
      currentBatch.length > 0 &&
      (currentTotal + slice.count > maxBatchQuestions || currentBatch.length >= 3)
    ) {
      batches.push(currentBatch);
      currentBatch = [];
      currentTotal = 0;
    }
    currentBatch.push(slice);
    currentTotal += slice.count;
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
}

export function startQuizInBackground(task: QuizJobTask): void {
  void processQuizInBackground(task);
}

export async function processQuizInBackground(task: QuizJobTask): Promise<void> {
  const {
    jobId,
    attemptId,
    courseId,
    count,
    difficulty,
    topic,
    coverAllDocs,
    apiConfig,
  } = task;

  const setQuizProgress = async (
    progress: number,
    statusText: string,
    questions?: QuizQuestion[]
  ) => {
    const clamped = Math.min(Math.max(Math.round(progress), 0), 100);
    await Promise.all([
      updateQuizAttempt(attemptId, {
        status: 'processing',
        statusText,
        ...(questions
          ? { questions, totalQuestions: questions.length }
          : {}),
      }),
      updateJob(jobId, {
        status: 'processing',
        progress: clamped,
        statusText,
        ...(questions ? { currentCount: questions.length } : {}),
        totalCount: count,
      }),
    ]);
  };

  try {
    const course = await getCourseById(courseId);
    if (!course) {
      throw new Error('Không tìm thấy khóa học.');
    }

    const indexedDocs = course.documents.filter((d) => d.status === 'indexed');
    if (indexedDocs.length === 0) {
      throw new Error('Khóa học chưa có giáo trình nào đã index xong.');
    }

    const uniqueFileNames = Array.from(
      new Set(indexedDocs.map((d) => d.fileName))
    );

    await setQuizProgress(
      5,
      `Đang tổng hợp ngữ cảnh từ ${uniqueFileNames.length} giáo trình...`
    );

    const chunksByFile = new Map<string, ContextChunk[]>();
    const localChunks = await readCourseChunks(courseId);
    const index = getPineconeIndex(
      apiConfig.pineconeKey,
      apiConfig.pineconeIndex,
      course.namespace
    );

    // Retrieve chunks for EVERY ready file (local JSON first, Pinecone fallback per file if missing)
    const missingLocalFiles: string[] = [];

    for (const fileName of uniqueFileNames) {
      const fileLocal = localChunks.filter((c) => c.fileName === fileName);
      if (fileLocal.length > 0) {
        const picked = topic
          ? scoreBm25Chunks(topic, fileLocal, 12)
          : sampleRandomItems(fileLocal, 12);
        chunksByFile.set(fileName, picked);
      } else {
        missingLocalFiles.push(fileName);
      }
    }

    if (missingLocalFiles.length > 0) {
      const fallbackResults = await Promise.all(
        missingLocalFiles.map(async (fileName) => {
          try {
            const queryRes = await index.query({
              vector: topic
                ? vectorizeText768(topic)
                : createRandomUnitVector(EMBEDDING_DIMENSION),
              topK: 20,
              includeMetadata: true,
              filter: { fileName: { $eq: fileName } },
            });

            const fileChunks: ContextChunk[] = (queryRes.matches || [])
              .map((m) => ({
                id: m.id,
                text: String(m.metadata?.text || ''),
                fileName: String(m.metadata?.fileName || fileName),
                chunkIndex: Number(m.metadata?.chunkIndex ?? 0),
              }))
              .filter((m) => m.text.length > 0);

            return { fileName, fileChunks };
          } catch {
            return { fileName, fileChunks: [] as ContextChunk[] };
          }
        })
      );

      for (const { fileName, fileChunks } of fallbackResults) {
        if (fileChunks.length > 0) {
          chunksByFile.set(fileName, fileChunks);
        }
      }
    }

    const availableFiles = Array.from(chunksByFile.keys());
    if (availableFiles.length === 0) {
      throw new Error(
        'Không tìm thấy dữ liệu đoạn trích của khóa học. Hãy thử upload hoặc bấm Thử lại tài liệu.'
      );
    }

    // Allocate hard per-file quotas
    const targetFiles = coverAllDocs
      ? availableFiles
      : sampleRandomItems(availableFiles, Math.min(3, availableFiles.length));
    const fileQuotas = allocateFileQuotas(targetFiles, count);
    const batches = buildFileBatches(fileQuotas, 14);

    const difficultyGuide: Record<QuizDifficulty, string> = {
      'Cơ bản':
        'Tập trung vào ghi nhớ khái niệm, định nghĩa, thuật ngữ và thông tin trực tiếp có trong giáo trình.',
      'Vận dụng':
        'Yêu cầu hiểu bản chất, so sánh, áp dụng kiến thức vào tình huống hoặc ví dụ cụ thể từ giáo trình.',
      'Nâng cao':
        'Câu hỏi phân tích sâu, tổng hợp nhiều ý, bẫy tinh tế đòi hỏi tư duy phản biện dựa trên giáo trình.',
    };

    const seenQuestions = new Set<string>();
    const mergedQuestions: QuizQuestion[] = [];
    let failedBatches = 0;
    let lastBatchError: string | null = null;
    const fileOffsetMap = new Map<string, number>();

    for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
      if (mergedQuestions.length >= count) break;
      if (batchIdx > 0) {
        await sleep(500);
      }

      const batchSlices = batches[batchIdx];
      const batchTotalCount = batchSlices.reduce((s, q) => s + q.count, 0);

      // Build explicit <document name="..."> blocks for each file in this batch
      const docBlocks: string[] = [];
      const quotaInstructions: string[] = [];

      for (const slice of batchSlices) {
        const allForFile = chunksByFile.get(slice.fileName) || [];
        const offset = fileOffsetMap.get(slice.fileName) || 0;
        const pickCount = Math.min(5, Math.max(3, slice.count));
        const pickedChunks: ContextChunk[] = [];

        for (let k = 0; k < Math.min(pickCount, allForFile.length); k++) {
          pickedChunks.push(allForFile[(offset + k) % allForFile.length]);
        }
        fileOffsetMap.set(slice.fileName, offset + pickedChunks.length);

        const bodyText = pickedChunks
          .map((c, idx) => {
            const clipped =
              c.text.length > 1250 ? `${c.text.slice(0, 1250)}...` : c.text;
            return `[Đoạn ${idx + 1} - phần #${c.chunkIndex + 1}]\n${clipped}`;
          })
          .join('\n\n');

        docBlocks.push(
          `<document name="${slice.fileName}">\n[TÀI LIỆU: ${slice.fileName}]\n${bodyText}\n</document>`
        );
        quotaInstructions.push(
          `- Tạo đúng ${slice.count} câu hỏi từ <document name="${slice.fileName}"> (ghi sourceFile = "${slice.fileName}").`
        );
      }

      await setQuizProgress(
        10 + Math.round((batchIdx / batches.length) * 85),
        `Đang sinh đề từ ${availableFiles.length}/${uniqueFileNames.length} giáo trình (đợt ${batchIdx + 1}/${batches.length}): ${mergedQuestions.length}/${count} câu...`
      );

      const prompt = `Bạn là giảng viên đại học chuyên nghiệp. Dựa HOÀN TOÀN vào các tài liệu giáo trình bên dưới, hãy tạo tổng cộng đúng ${batchTotalCount} câu hỏi trắc nghiệm tiếng Việt chất lượng cao.

CHỈ TIÊU PHÂN BỔ BẮT BUỘC THEO TỪNG TÀI LIỆU:
${quotaInstructions.join('\n')}

Thông tin yêu cầu:
- Khóa học: ${course.name}
- Độ khó: ${difficulty} (${difficultyGuide[difficulty]})
- Chủ đề trọng tâm: ${topic ? topic : 'Bám sát nội dung đặc trưng của từng tài liệu được giao'}
- Mỗi câu hỏi có đúng 4 đáp án lựa chọn (không ghi tiền tố A., B., C., D. trong nội dung option), chỉ có 1 đáp án đúng duy nhất (correctIndex từ 0 đến 3).
- Phần explanation phải giải thích rõ ràng vì sao đáp án đúng là chính xác và trích dẫn ý từ tài liệu tương ứng.
- Trường sourceFile BẮT BUỘC phải ghi chính xác tên file trong thuộc tính name="..." của thẻ <document> chứa câu hỏi đó.

Ngữ cảnh các tài liệu:
${docBlocks.join('\n\n')}`;

      try {
        const { response } = await generateWithRetryAndFallback(
          apiConfig.geminiKey,
          apiConfig.geminiModel,
          {
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: {
                          type: Type.STRING,
                          description:
                            'ID duy nhất cho câu hỏi, ví dụ q1, q2...',
                        },
                        question: {
                          type: Type.STRING,
                          description:
                            'Nội dung câu hỏi trắc nghiệm rõ ràng, bám sát giáo trình',
                        },
                        options: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                          description: 'Danh sách đúng 4 đáp án lựa chọn',
                        },
                        correctIndex: {
                          type: Type.INTEGER,
                          description:
                            'Chỉ số đáp án đúng trong mảng options (0, 1, 2 hoặc 3)',
                        },
                        explanation: {
                          type: Type.STRING,
                          description:
                            'Giải thích chi tiết tại sao đáp án này đúng và trích dẫn ý từ giáo trình',
                        },
                        sourceFile: {
                          type: Type.STRING,
                          description:
                            'Tên chính xác của file giáo trình từ thuộc tính <document name="...">',
                        },
                      },
                      required: [
                        'id',
                        'question',
                        'options',
                        'correctIndex',
                        'explanation',
                        'sourceFile',
                      ],
                      propertyOrdering: [
                        'id',
                        'question',
                        'options',
                        'correctIndex',
                        'explanation',
                        'sourceFile',
                      ],
                    },
                  },
                },
                required: ['questions'],
              },
            },
          }
        );

        const rawJson = response.text;
        if (!rawJson) continue;
        const parsed = JSON.parse(rawJson) as { questions?: QuizQuestion[] };

        for (const q of parsed.questions || []) {
          const norm = (q.question || '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');
          if (!norm || seenQuestions.has(norm)) continue;
          seenQuestions.add(norm);

          mergedQuestions.push({
            ...q,
            id: `q_${mergedQuestions.length + 1}_${Date.now()}`,
            options: Array.isArray(q.options) ? q.options.slice(0, 4) : [],
            correctIndex:
              typeof q.correctIndex === 'number' &&
              q.correctIndex >= 0 &&
              q.correctIndex <= 3
                ? q.correctIndex
                : 0,
          });

          if (mergedQuestions.length >= count) break;
        }

        const pct = Math.min(
          95,
          10 + Math.round((mergedQuestions.length / count) * 85)
        );
        await setQuizProgress(
          pct,
          `Đang sinh đề từ ${availableFiles.length}/${uniqueFileNames.length} giáo trình: ${mergedQuestions.length}/${count} câu...`,
          [...mergedQuestions]
        );
      } catch (err) {
        failedBatches++;
        lastBatchError =
          err instanceof Error ? err.message : 'Lỗi không xác định từ Gemini.';
      }
    }

    if (mergedQuestions.length === 0) {
      throw new Error(
        lastBatchError || 'Gemini không trả về câu hỏi hợp lệ nào.'
      );
    }

    // Shuffle questions across all batches so chapters/files are evenly mixed
    const finalQuestions = shuffleArray(mergedQuestions).map((q, idx) => ({
      ...q,
      id: `q_${idx + 1}_${Date.now()}`,
    }));

    const coveredCount = new Set(
      finalQuestions.map((q) => q.sourceFile).filter(Boolean)
    ).size;

    const warning =
      failedBatches > 0
        ? `Một số đợt tạo câu hỏi gặp lỗi quá tải nên hệ thống đã lưu ${finalQuestions.length}/${count} câu hỏi (phủ ${coveredCount}/${uniqueFileNames.length} giáo trình).`
        : undefined;

    await Promise.all([
      updateQuizAttempt(attemptId, {
        status: 'completed',
        questions: finalQuestions,
        totalQuestions: finalQuestions.length,
        statusText:
          warning ||
          `Hoàn tất ${finalQuestions.length} câu hỏi • Phủ ${coveredCount}/${uniqueFileNames.length} giáo trình`,
        warning,
      }),
      updateJob(jobId, {
        status: 'completed',
        progress: 100,
        statusText:
          warning ||
          `Hoàn tất ${finalQuestions.length} câu hỏi (${coveredCount}/${uniqueFileNames.length} giáo trình)`,
        currentCount: finalQuestions.length,
        totalCount: count,
      }),
    ]);
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : 'Lỗi khi tạo đề trắc nghiệm.';
    await Promise.all([
      updateQuizAttempt(attemptId, {
        status: 'error',
        statusText: errorMessage,
        warning: errorMessage,
      }),
      updateJob(jobId, {
        status: 'error',
        statusText: errorMessage,
        error: errorMessage,
      }),
    ]);
  }
}
