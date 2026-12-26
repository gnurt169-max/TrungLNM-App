import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import {
  addDocumentToCourse,
  ensureUploadsDir,
  getCourseById,
  upsertJob,
} from '@/lib/db';
import { enqueueDocumentProcessing } from '@/lib/jobs';
import { resolveApiConfig } from '@/lib/rag';
import type { BackgroundJob, CourseDocument } from '@/lib/types';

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

    const apiConfig = await resolveApiConfig(req.headers);

    const formData = await req.formData();
    const files = formData
      .getAll('files')
      .filter((item): item is File => item instanceof File);

    if (files.length === 0) {
      return NextResponse.json(
        { error: 'Vui lòng chọn ít nhất một file .pdf, .docx hoặc .pptx.' },
        { status: 400 }
      );
    }

    const uploadsDir = await ensureUploadsDir();
    const createdDocs: CourseDocument[] = [];
    const createdJobs: BackgroundJob[] = [];

    for (const file of files) {
      const fileName = file.name;
      const lower = fileName.toLowerCase();
      if (
        !lower.endsWith('.pdf') &&
        !lower.endsWith('.docx') &&
        !lower.endsWith('.pptx')
      ) {
        continue;
      }

      const docId = crypto.randomUUID().slice(0, 12);
      const jobId = `job_upload_${crypto.randomUUID().slice(0, 10)}`;
      const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const tempFilePath = path.join(uploadsDir, `${docId}_${safeFileName}`);

      const arrayBuffer = await file.arrayBuffer();
      await fs.writeFile(tempFilePath, Buffer.from(arrayBuffer));

      const doc = await addDocumentToCourse(courseId, {
        id: docId,
        fileName,
        fileSize: file.size,
        chunkCount: 0,
        status: 'processing',
        progress: 0,
        statusText: 'Đang chờ xử lý ngầm...',
        jobId,
        tempFilePath,
      });

      const job = await upsertJob({
        id: jobId,
        type: 'upload',
        courseId,
        targetId: docId,
        title: fileName,
        status: 'processing',
        progress: 0,
        statusText: 'Đang chờ xử lý ngầm...',
      });

      if (doc) createdDocs.push(doc);
      createdJobs.push(job);

      // Fire-and-forget worker decoupled from HTTP connection
      enqueueDocumentProcessing({
        jobId,
        courseId,
        namespace: course.namespace,
        docId,
        fileName,
        tempFilePath,
        apiConfig,
      });
    }

    if (createdDocs.length === 0) {
      return NextResponse.json(
        { error: 'Chỉ hỗ trợ định dạng file .pdf, .docx và .pptx.' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        documents: createdDocs,
        jobs: createdJobs,
      },
      { status: 202 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi tiếp nhận tài liệu upload.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
