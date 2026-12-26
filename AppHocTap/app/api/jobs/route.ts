import { NextResponse } from 'next/server';
import {
  cancelStuckJobs,
  cleanupStaleJobsOnStartup,
  getJobs,
} from '@/lib/db';

export async function GET(req: Request) {
  try {
    await cleanupStaleJobsOnStartup();
    const { searchParams } = new URL(req.url);
    const courseId = searchParams.get('courseId') || undefined;
    const jobs = await getJobs(courseId);
    return NextResponse.json({ jobs });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi tải danh sách tác vụ chạy ngầm.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const courseId = searchParams.get('courseId') || undefined;
    const cancelled = await cancelStuckJobs(courseId);
    return NextResponse.json({ ok: true, cancelled });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi hủy các tác vụ đang treo.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
