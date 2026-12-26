import { NextResponse } from 'next/server';
import { cleanupStaleJobsOnStartup, createCourse, getCourses } from '@/lib/db';

export async function GET() {
  try {
    await cleanupStaleJobsOnStartup();
    const courses = await getCourses();
    return NextResponse.json({ courses });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi tải danh sách khóa học.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: string; description?: string };
    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json(
        { error: 'Tên khóa học không được để trống.' },
        { status: 400 }
      );
    }

    const course = await createCourse(name, body.description);
    return NextResponse.json({ course }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi tạo khóa học mới.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
