import fs from 'node:fs/promises';
import { NextResponse } from 'next/server';
import {
  getCourseById,
  getDocumentById,
  updateDocumentInCourse,
  upsertJob,
} from '@/lib/db';
import { enqueueDocumentProcessing } from '@/lib/jobs';
import { resolveApiConfig } from '@/lib/rag';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; docId: string }> }
) {
  try {
    const { id: courseId, docId } = await context.params;
    const course = await getCourseById(courseId);
    if (!course) {
      return NextResponse.json(
        { error: 'Không tìm thấy khóa học.' },
        { status: 404 }
      );
    }

    const doc = await getDocumentById(courseId, docId);
    if (!doc) {
      return NextResponse.json(
        { error: 'Không tìm thấy tài liệu.' },
        { status: 404 }
      );
    }

    if (!doc.tempFilePath) {
      return NextResponse.json(
        {
          error:
            'File tạm không còn trên ổ cứng. Vui lòng upload lại file này từ máy tính.',
        },
        { status: 400 }
      );
    }

    try {
      await fs.access(doc.tempFilePath);
    } catch {
      return NextResponse.json(
        {
          error:
            'File tạm đã bị xóa khỏi /data/uploads. Vui lòng upload lại file này.',
        },
        { status: 400 }
      );
    }

    const apiConfig = await resolveApiConfig(req.headers);
    const jobId = doc.jobId || `job_upload_${crypto.randomUUID().slice(0, 10)}`;

    const updatedDoc = await updateDocumentInCourse(courseId, docId, {
      status: 'processing',
      progress: 0,
      statusText: 'Đang xếp hàng thử lại...',
      errorMessage: undefined,
      jobId,
    });

    const job = await upsertJob({
      id: jobId,
      type: 'upload',
      courseId,
      targetId: docId,
      title: doc.fileName,
      status: 'processing',
      progress: 0,
      statusText: 'Đang xếp hàng thử lại...',
      error: undefined,
    });

    enqueueDocumentProcessing({
      jobId,
      courseId,
      namespace: course.namespace,
      docId,
      fileName: doc.fileName,
      tempFilePath: doc.tempFilePath,
      apiConfig,
    });

    return NextResponse.json(
      { ok: true, document: updatedDoc, job },
      { status: 202 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Không thể thử lại xử lý tài liệu.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
