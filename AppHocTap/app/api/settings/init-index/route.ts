import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { Pinecone } from '@pinecone-database/pinecone';
import { writeConfig } from '@/lib/db';
import { EMBEDDING_DIMENSION, resolveApiConfig } from '@/lib/rag';

export async function POST(req: Request) {
  try {
    const { geminiKey, geminiModel, pineconeKey, pineconeIndex } =
      await resolveApiConfig(req.headers);

    // 1. Verify Gemini API key with configured text generation model only
    // (Embeddings run 100% locally via @huggingface/transformers)
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    try {
      await ai.models.generateContent({
        model: geminiModel,
        contents: 'Trả lời ngắn: OK',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi không xác định';
      return NextResponse.json(
        { error: `Gemini API Key hoặc model "${geminiModel}" không hợp lệ: ${msg}` },
        { status: 400 }
      );
    }

    // 2. Verify Pinecone API key & check/create index
    const pc = new Pinecone({ apiKey: pineconeKey });
    const listRes = await pc.listIndexes();
    const existing = listRes.indexes?.find((idx) => idx.name === pineconeIndex);

    if (existing) {
      if (existing.dimension && existing.dimension !== EMBEDDING_DIMENSION) {
        return NextResponse.json(
          {
            error: `Index "${pineconeIndex}" đã tồn tại nhưng có dimension=${existing.dimension} (yêu cầu ${EMBEDDING_DIMENSION}). Vui lòng chọn tên Index khác.`,
          },
          { status: 400 }
        );
      }

      await writeConfig({
        geminiApiKey: geminiKey,
        geminiModel,
        pineconeApiKey: pineconeKey,
        pineconeIndexName: pineconeIndex,
        verified: true,
      });

      return NextResponse.json({
        ok: true,
        created: false,
        indexName: pineconeIndex,
        message: `Đã kết nối thành công! Gemini (${geminiModel}), Local Embedding (768d) và Pinecone Index "${pineconeIndex}" đã sẵn sàng.`,
      });
    }

    // Create new serverless index (dimension 768, cosine, aws us-east-1)
    await pc.createIndex({
      name: pineconeIndex,
      dimension: EMBEDDING_DIMENSION,
      metric: 'cosine',
      spec: {
        serverless: {
          cloud: 'aws',
          region: 'us-east-1',
        },
      },
      waitUntilReady: true,
    });

    await writeConfig({
      geminiApiKey: geminiKey,
      geminiModel,
      pineconeApiKey: pineconeKey,
      pineconeIndexName: pineconeIndex,
      verified: true,
    });

    return NextResponse.json({
      ok: true,
      created: true,
      indexName: pineconeIndex,
      message: `Đã tạo mới và kết nối thành công Index "${pineconeIndex}" (dimension: 768, cosine)!`,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Không thể kiểm tra kết nối API.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
