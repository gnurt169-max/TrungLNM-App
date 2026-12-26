import { NextResponse } from 'next/server';
import { deleteCourse, getCourseById, readConfig } from '@/lib/db';
import { getPineconeIndex } from '@/lib/rag';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const course = await getCourseById(id);
    if (!course) {
      return NextResponse.json(
        { error: 'Không tìm thấy khóa học.' },
        { status: 404 }
      );
    }

    const storedConfig = await readConfig();
    const pineconeKey =
      req.headers.get('x-pinecone-key')?.trim() || storedConfig.pineconeApiKey;
    const pineconeIndex =
      req.headers.get('x-pinecone-index')?.trim() ||
      storedConfig.pineconeIndexName ||
      'local-study-quiz';

    let pineconeWarning: string | null = null;
    if (pineconeKey && course.documents.length > 0) {
      try {
        const index = getPineconeIndex(
          pineconeKey,
          pineconeIndex,
          course.namespace
        );
        await index.deleteAll();
      } catch (err) {
        pineconeWarning =
          err instanceof Error
            ? `Đã xóa khóa học cục bộ nhưng chưa xóa được namespace trên Pinecone: ${err.message}`
            : 'Đã xóa khóa học cục bộ nhưng gặp lỗi khi dọn Pinecone namespace.';
      }
    }

    await deleteCourse(id);
    return NextResponse.json({
      ok: true,
      warning: pineconeWarning,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi xóa khóa học.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
