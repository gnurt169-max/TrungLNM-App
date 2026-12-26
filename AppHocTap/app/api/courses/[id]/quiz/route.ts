import { NextResponse } from 'next/server';
import { addQuizAttempt, getCourseById, upsertJob } from '@/lib/db';
import { startQuizInBackground } from '@/lib/jobs';
import { resolveApiConfig } from '@/lib/rag';
import type { QuizDifficulty } from '@/lib/types';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: courseId } = await context.params;
    const course = await getCourseById(courseId);
    if (!course) {
      return NextResponse.json(
        { error: 'Không tìm thấy khóa học.' },
        { status: 404 }
      );
    }

    const indexedDocs = course.documents.filter((d) => d.status === 'indexed');
    if (indexedDocs.length === 0) {
      return NextResponse.json(
        {
          error:
            'Khóa học chưa có giáo trình nào sẵn sàng. Hãy upload file .pdf, .docx hoặc .pptx và đợi xử lý xong trước.',
        },
        { status: 400 }
      );
    }

    const apiConfig = await resolveApiConfig(req.headers);

    const body = (await req.json()) as {
      count?: number;
      difficulty?: QuizDifficulty;
      topic?: string;
      coverAllDocs?: boolean;
    };

    const count = Math.min(Math.max(Math.round(Number(body.count) || 10), 5), 100);
    const difficulty: QuizDifficulty = body.difficulty || 'Vận dụng';
    const topic = body.topic?.trim() || '';
    const coverAllDocs = body.coverAllDocs !== false;

    const attemptId = `quiz_${crypto.randomUUID().slice(0, 10)}`;
    const jobId = `job_quiz_${crypto.randomUUID().slice(0, 10)}`;

    const attempt = await addQuizAttempt({
      id: attemptId,
      courseId,
      difficulty,
      topic: topic || undefined,
      totalQuestions: 0,
      targetQuestions: count,
      correctCount: 0,
      questions: [],
      userAnswers: {},
      status: 'processing',
      jobId,
      statusText: `Đang tổng hợp kiến thức từ ${indexedDocs.length} giáo trình...`,
    });

    const job = await upsertJob({
      id: jobId,
      type: 'quiz',
      courseId,
      targetId: attemptId,
      title: `Đề ${count} câu (${difficulty})${topic ? ` • ${topic}` : ''}`,
      status: 'processing',
      progress: 0,
      statusText: `Đang khởi tạo đề ${count} câu...`,
      currentCount: 0,
      totalCount: count,
    });

    // Fire-and-forget background quiz worker
    startQuizInBackground({
      jobId,
      attemptId,
      courseId,
      count,
      difficulty,
      topic,
      coverAllDocs,
      apiConfig,
    });

    return NextResponse.json(
      {
        ok: true,
        jobId,
        attemptId,
        attempt,
        job,
      },
      { status: 202 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi khởi tạo tác vụ tạo đề.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
