import { NextResponse } from 'next/server';
import {
  addQuizAttempt,
  getCourseById,
  getHistoryByCourse,
  updateQuizAttempt,
} from '@/lib/db';
import type { QuizAttempt } from '@/lib/types';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: courseId } = await context.params;
    const history = await getHistoryByCourse(courseId);
    return NextResponse.json({ history });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi tải lịch sử làm bài.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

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

    const body = (await req.json()) as Omit<
      QuizAttempt,
      'id' | 'courseId' | 'createdAt'
    >;

    const attempt = await addQuizAttempt({
      courseId,
      difficulty: body.difficulty,
      topic: body.topic,
      totalQuestions: body.totalQuestions,
      targetQuestions: body.targetQuestions ?? body.totalQuestions,
      correctCount: body.correctCount,
      questions: body.questions,
      userAnswers: body.userAnswers,
      isRetry: body.isRetry,
      status: body.status || 'completed',
    });

    return NextResponse.json({ attempt }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi lưu lịch sử làm bài.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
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

    const body = (await req.json()) as {
      attemptId?: string;
      userAnswers?: Record<string, number>;
      correctCount?: number;
    };

    if (!body.attemptId) {
      return NextResponse.json(
        { error: 'Thiếu attemptId để cập nhật.' },
        { status: 400 }
      );
    }

    const updated = await updateQuizAttempt(body.attemptId, {
      ...(body.userAnswers ? { userAnswers: body.userAnswers } : {}),
      ...(typeof body.correctCount === 'number'
        ? { correctCount: body.correctCount }
        : {}),
    });

    if (!updated) {
      return NextResponse.json(
        { error: 'Không tìm thấy bài làm trong lịch sử.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ attempt: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Lỗi khi cập nhật lịch sử làm bài.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
