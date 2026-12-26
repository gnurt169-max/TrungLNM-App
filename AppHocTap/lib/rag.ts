import { GoogleGenAI } from '@google/genai';
import { Pinecone } from '@pinecone-database/pinecone';
import { readConfig } from './db';
import { FAST_VECTOR_DIMENSION, vectorizeTexts768 } from './fastVectorizer';
import type { ApiConfig } from './types';

export const EMBEDDING_MODEL = 'fast-local-bm25-768d';
export const EMBEDDING_DIMENSION = FAST_VECTOR_DIMENSION;
export const QUIZ_MODEL = 'gemini-3.5-flash-lite';

export async function resolveApiConfig(headers: Headers): Promise<ApiConfig> {
  const stored = await readConfig();
  const geminiKey =
    headers.get('x-gemini-key')?.trim() || stored.geminiApiKey || '';
  const geminiModel =
    headers.get('x-gemini-model')?.trim() || stored.geminiModel || QUIZ_MODEL;
  const pineconeKey =
    headers.get('x-pinecone-key')?.trim() || stored.pineconeApiKey || '';
  const pineconeIndex =
    headers.get('x-pinecone-index')?.trim() ||
    stored.pineconeIndexName ||
    'local-study-quiz';

  if (!geminiKey) {
    throw new Error('Thiếu Gemini API Key. Vui lòng cấu hình trong Cài đặt API.');
  }
  if (!pineconeKey) {
    throw new Error('Thiếu Pinecone API Key. Vui lòng cấu hình trong Cài đặt API.');
  }
  if (!pineconeIndex) {
    throw new Error('Thiếu Pinecone Index Name. Vui lòng cấu hình trong Cài đặt API.');
  }

  return { geminiKey, geminiModel, pineconeKey, pineconeIndex };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

function extractDrawingMlText(xml: string): string {
  const paragraphs = xml.split(/<\/a:p>/i);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const runs: string[] = [];
    const regex = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(para)) !== null) {
      const decoded = decodeXmlEntities(match[1]);
      if (decoded) runs.push(decoded);
    }
    const line = runs.join('').trim();
    if (line) lines.push(line);
  }

  return lines.join('\n');
}

async function extractPptxText(buffer: Buffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);

  const slideEntries = Object.keys(zip.files)
    .map((filePath) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(filePath);
      return m ? { filePath, slideNum: Number(m[1]) } : null;
    })
    .filter((item): item is { filePath: string; slideNum: number } =>
      Boolean(item)
    )
    .sort((a, b) => a.slideNum - b.slideNum);

  const sections: string[] = [];

  for (const { filePath, slideNum } of slideEntries) {
    const slideXml = await zip.files[filePath].async('string');
    const slideText = extractDrawingMlText(slideXml);

    // Resolve speaker notes via slide relationships if present, else fallback by index
    let notesPath: string | null = null;
    const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
    if (zip.files[relsPath]) {
      const relsXml = await zip.files[relsPath].async('string');
      const notesMatch = /Target="[^"]*?(notesSlides\/notesSlide\d+\.xml)"/i.exec(
        relsXml
      );
      if (notesMatch) {
        notesPath = `ppt/${notesMatch[1]}`;
      }
    }
    if (!notesPath) {
      const fallbackPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
      if (zip.files[fallbackPath]) {
        notesPath = fallbackPath;
      }
    }

    let notesText = '';
    if (notesPath && zip.files[notesPath]) {
      const notesXml = await zip.files[notesPath].async('string');
      const rawNotes = extractDrawingMlText(notesXml);
      // Filter out standalone slide number line if PowerPoint included it in notes
      const filteredNotes = rawNotes
        .split('\n')
        .filter((line) => line.trim() !== String(slideNum))
        .join('\n')
        .trim();
      notesText = filteredNotes;
    }

    if (slideText || notesText) {
      const parts = [`[Slide ${slideNum}]`];
      if (slideText) parts.push(slideText);
      if (notesText) parts.push(`[Speaker Notes]\n${notesText}`);
      sections.push(parts.join('\n'));
    }
  }

  return sections.join('\n\n');
}

export async function extractTextFromBuffer(
  buffer: Buffer,
  fileName: string
): Promise<string> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.pdf')) {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      return result.text || '';
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  if (lower.endsWith('.docx')) {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    return result.value || '';
  }

  if (lower.endsWith('.pptx')) {
    return extractPptxText(buffer);
  }

  throw new Error(
    `Định dạng file "${fileName}" không được hỗ trợ. Chỉ chấp nhận .pdf, .docx và .pptx.`
  );
}

export function chunkText(
  rawText: string,
  chunkSize = 1500,
  overlap = 200
): string[] {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];

  const chunks: string[] = [];
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + chunkSize, normalized.length);

    if (end < normalized.length) {
      // Prefer breaking at paragraph, sentence, or word boundary
      const slice = normalized.slice(start, end);
      const lastPara = slice.lastIndexOf('\n\n');
      const lastSentence = Math.max(
        slice.lastIndexOf('. '),
        slice.lastIndexOf('? '),
        slice.lastIndexOf('! '),
        slice.lastIndexOf('\n')
      );
      const lastSpace = slice.lastIndexOf(' ');

      if (lastPara > chunkSize * 0.5) {
        end = start + lastPara + 2;
      } else if (lastSentence > chunkSize * 0.5) {
        end = start + lastSentence + 1;
      } else if (lastSpace > chunkSize * 0.5) {
        end = start + lastSpace;
      }
    }

    const chunk = normalized.slice(start, end).trim();
    if (chunk.length > 30) {
      chunks.push(chunk);
    }

    if (end >= normalized.length) break;
    start = Math.max(end - overlap, start + 1);
  }

  return chunks;
}

export async function embedTexts(
  _geminiKey: string,
  texts: string[]
): Promise<number[][]> {
  return vectorizeTexts768(texts);
}

export function getPineconeIndex(
  pineconeKey: string,
  indexName: string,
  namespace: string
) {
  const pc = new Pinecone({ apiKey: pineconeKey });
  return pc.index({ name: indexName, namespace });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientGeminiError(err: unknown): boolean {
  const msg =
    err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const lower = msg.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('429') ||
    lower.includes('too many requests') ||
    lower.includes('resource_exhausted') ||
    lower.includes('overloaded')
  );
}

const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
];

export async function generateWithRetryAndFallback(
  geminiKey: string,
  primaryModel: string,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const modelChain = Array.from(
    new Set([primaryModel, ...FALLBACK_GEMINI_MODELS])
  );
  const retryDelaysMs = [2000, 4000, 8000];

  let lastError: unknown;

  for (const model of modelChain) {
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        const response = await ai.models.generateContent({
          ...params,
          model,
        });
        return { response, usedModel: model };
      } catch (err) {
        lastError = err;
        if (!isTransientGeminiError(err)) {
          throw err;
        }
        if (attempt < retryDelaysMs.length) {
          await sleep(retryDelaysMs[attempt]);
        }
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Gemini API quá tải (503/429) sau nhiều lần thử lại.');
}
