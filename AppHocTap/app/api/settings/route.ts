import { NextResponse } from 'next/server';
import { readConfig, writeConfig } from '@/lib/db';

export async function GET() {
  try {
    const config = await readConfig();
    return NextResponse.json(config);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Không thể đọc cấu hình API.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      geminiApiKey?: string;
      geminiModel?: string;
      pineconeApiKey?: string;
      pineconeIndexName?: string;
      geminiKey?: string;
      pineconeKey?: string;
      pineconeIndex?: string;
      verified?: boolean;
    };

    const existing = await readConfig();
    const nextConfig = {
      geminiApiKey: (
        body.geminiApiKey ??
        body.geminiKey ??
        existing.geminiApiKey ??
        ''
      ).trim(),
      geminiModel:
        (
          body.geminiModel ??
          existing.geminiModel ??
          'gemini-3.5-flash-lite'
        ).trim() || 'gemini-3.5-flash-lite',
      pineconeApiKey: (
        body.pineconeApiKey ??
        body.pineconeKey ??
        existing.pineconeApiKey ??
        ''
      ).trim(),
      pineconeIndexName:
        (
          body.pineconeIndexName ??
          body.pineconeIndex ??
          existing.pineconeIndexName ??
          'local-study-quiz'
        ).trim() || 'local-study-quiz',
      verified:
        typeof body.verified === 'boolean'
          ? body.verified
          : Boolean(existing.verified),
    };

    await writeConfig(nextConfig);
    return NextResponse.json({ ok: true, config: nextConfig });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Không thể lưu cấu hình API.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
