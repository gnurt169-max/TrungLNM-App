'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  XCircle,
  RotateCcw,
  FileText,
  History,
  Trophy,
  ChevronRight,
  BookMarked,
  AlertCircle,
} from 'lucide-react';
import type {
  ApiConfig,
  BackgroundJob,
  Course,
  QuizAttempt,
  QuizDifficulty,
  QuizQuestion,
} from '@/lib/types';
import { buildApiHeaders } from '@/lib/client-api';

interface QuizPanelProps {
  course: Course;
  apiConfig: ApiConfig;
  history: QuizAttempt[];
  onQuizStarted: (attempt: QuizAttempt, job: BackgroundJob) => void;
  onHistoryAdded: (attempt: QuizAttempt) => void;
  onHistoryUpdated: (attempt: QuizAttempt) => void;
  onRequireSettings: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const QUESTION_COUNTS = [10, 20, 30, 40, 50, 60] as const;
const DIFFICULTIES: QuizDifficulty[] = ['Cơ bản', 'Vận dụng', 'Nâng cao'];
const OPTION_LABELS = ['A', 'B', 'C', 'D'];

export function QuizPanel({
  course,
  apiConfig,
  history,
  onQuizStarted,
  onHistoryAdded,
  onHistoryUpdated,
  onRequireSettings,
  onToast,
}: QuizPanelProps) {
  const [count, setCount] = useState<number>(10);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('Vận dụng');
  const [topic, setTopic] = useState('');
  const [coverAllDocs, setCoverAllDocs] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Active quiz state: linked either to a persistent server attemptId or a local retry set
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [localQuestions, setLocalQuestions] = useState<QuizQuestion[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<string, number>>({});
  const [isRetryMode, setIsRetryMode] = useState(false);
  const [hasSavedRetry, setHasSavedRetry] = useState(false);
  const [savingAttempt, setSavingAttempt] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const prevCourseIdRef = useRef<string>(course.id);
  const notifiedCompletedRef = useRef<Set<string>>(new Set());

  // Reset active state when switching courses
  useEffect(() => {
    if (prevCourseIdRef.current !== course.id) {
      prevCourseIdRef.current = course.id;
      setActiveAttemptId(null);
      setLocalQuestions([]);
      setUserAnswers({});
      setIsRetryMode(false);
      setHasSavedRetry(false);
      setShowHistory(false);
    }
  }, [course.id]);

  // Automatically recover any background-generating quiz on tab reopen / reload
  useEffect(() => {
    if (activeAttemptId || isRetryMode) return;
    const runningAttempt = history.find((h) => h.status === 'processing');
    if (runningAttempt) {
      setActiveAttemptId(runningAttempt.id);
      setUserAnswers(runningAttempt.userAnswers || {});
    }
  }, [activeAttemptId, history, isRetryMode]);

  const activeServerAttempt = useMemo(
    () =>
      activeAttemptId
        ? history.find((h) => h.id === activeAttemptId) || null
        : null,
    [activeAttemptId, history]
  );

  // Notify once when an active background quiz finishes
  useEffect(() => {
    if (!activeServerAttempt) return;
    if (
      activeServerAttempt.status === 'completed' &&
      !notifiedCompletedRef.current.has(activeServerAttempt.id)
    ) {
      notifiedCompletedRef.current.add(activeServerAttempt.id);
      if (activeServerAttempt.warning) {
        onToast('info', activeServerAttempt.warning);
      } else {
        onToast(
          'success',
          `Đã hoàn tất ${activeServerAttempt.questions.length} câu hỏi trắc nghiệm (${activeServerAttempt.difficulty}) và lưu vào Lịch sử.`
        );
      }
    } else if (
      activeServerAttempt.status === 'error' &&
      !notifiedCompletedRef.current.has(activeServerAttempt.id)
    ) {
      notifiedCompletedRef.current.add(activeServerAttempt.id);
      onToast(
        'error',
        activeServerAttempt.statusText || 'Tạo đề chạy ngầm gặp lỗi.'
      );
    }
  }, [activeServerAttempt, onToast]);

  const questions = activeServerAttempt
    ? activeServerAttempt.questions
    : localQuestions;
  const isGeneratingInBackground =
    activeServerAttempt?.status === 'processing';
  const targetQuestions =
    activeServerAttempt?.targetQuestions ?? questions.length;

  const readyDocs = course.documents.filter((d) => d.status === 'indexed');
  const coveredSourcesCount = useMemo(
    () =>
      new Set(questions.map((q) => q.sourceFile?.trim()).filter(Boolean)).size,
    [questions]
  );
  const answeredCount = Object.keys(userAnswers).length;
  const correctCount = questions.reduce((acc, q) => {
    return userAnswers[q.id] === q.correctIndex ? acc + 1 : acc;
  }, 0);
  const wrongCount = answeredCount - correctCount;
  const wrongQuestions = questions.filter(
    (q) => userAnswers[q.id] !== undefined && userAnswers[q.id] !== q.correctIndex
  );
  const isQuizCompleted =
    !isGeneratingInBackground &&
    questions.length > 0 &&
    answeredCount === questions.length;
  const progressPercent =
    questions.length > 0
      ? Math.round((answeredCount / questions.length) * 100)
      : 0;

  const persistAnswersPatch = useCallback(
    async (
      attemptId: string,
      answers: Record<string, number>,
      quizQuestions: QuizQuestion[]
    ) => {
      setSavingAttempt(true);
      try {
        const correct = quizQuestions.reduce(
          (acc, q) => (answers[q.id] === q.correctIndex ? acc + 1 : acc),
          0
        );
        const res = await fetch(`/api/courses/${course.id}/history`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attemptId,
            userAnswers: answers,
            correctCount: correct,
          }),
        });
        const data = (await res.json()) as { attempt?: QuizAttempt };
        if (res.ok && data.attempt) {
          onHistoryUpdated(data.attempt);
        }
      } catch {
        // silent sync error
      } finally {
        setSavingAttempt(false);
      }
    },
    [course.id, onHistoryUpdated]
  );

  const saveRetryAttempt = useCallback(
    async (
      quizQuestions: QuizQuestion[],
      answers: Record<string, number>
    ) => {
      setSavingAttempt(true);
      try {
        const correct = quizQuestions.reduce(
          (acc, q) => (answers[q.id] === q.correctIndex ? acc + 1 : acc),
          0
        );
        const res = await fetch(`/api/courses/${course.id}/history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            difficulty,
            topic: topic.trim() || undefined,
            totalQuestions: quizQuestions.length,
            targetQuestions: quizQuestions.length,
            correctCount: correct,
            questions: quizQuestions,
            userAnswers: answers,
            isRetry: true,
            status: 'completed',
          }),
        });
        const data = (await res.json()) as {
          attempt?: QuizAttempt;
          error?: string;
        };
        if (!res.ok || !data.attempt) {
          throw new Error(data.error || 'Không thể lưu lịch sử làm bài.');
        }
        onHistoryAdded(data.attempt);
        setHasSavedRetry(true);
        onToast('success', 'Đã lưu kết quả làm lại vào lịch sử khóa học.');
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Lỗi khi lưu lịch sử làm bài.';
        onToast('error', msg);
      } finally {
        setSavingAttempt(false);
      }
    },
    [course.id, difficulty, onHistoryAdded, onToast, topic]
  );

  // Auto-save retry session when completed
  useEffect(() => {
    if (
      isRetryMode &&
      !activeAttemptId &&
      localQuestions.length > 0 &&
      answeredCount === localQuestions.length &&
      !hasSavedRetry &&
      !savingAttempt
    ) {
      void saveRetryAttempt(localQuestions, userAnswers);
    }
  }, [
    activeAttemptId,
    answeredCount,
    hasSavedRetry,
    isRetryMode,
    localQuestions,
    saveRetryAttempt,
    savingAttempt,
    userAnswers,
  ]);

  const handleGenerateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!apiConfig.geminiKey || !apiConfig.pineconeKey) {
      onToast(
        'error',
        'Vui lòng cấu hình Gemini API Key và Pinecone API Key trước khi tạo đề.'
      );
      onRequireSettings();
      return;
    }

    if (readyDocs.length === 0) {
      onToast(
        'error',
        'Khóa học chưa có giáo trình nào đã sẵn sàng. Hãy upload và đợi xử lý xong trước.'
      );
      return;
    }

    const normalizedCount = Math.min(Math.max(Math.round(count) || 10, 5), 100);
    if (normalizedCount !== count) setCount(normalizedCount);

    setSubmitting(true);
    try {
      const res = await fetch(`/api/courses/${course.id}/quiz`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildApiHeaders(apiConfig),
        },
        body: JSON.stringify({
          count: normalizedCount,
          difficulty,
          topic: topic.trim() || undefined,
          coverAllDocs,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        attempt?: QuizAttempt;
        job?: BackgroundJob;
        error?: string;
      };

      if (!res.ok || !data.attempt || !data.job) {
        throw new Error(data.error || 'Không thể khởi tạo tác vụ tạo đề.');
      }

      notifiedCompletedRef.current.delete(data.attempt.id);
      setActiveAttemptId(data.attempt.id);
      setLocalQuestions([]);
      setUserAnswers({});
      setIsRetryMode(false);
      setHasSavedRetry(false);
      setShowHistory(false);
      onQuizStarted(data.attempt, data.job);
      onToast(
        'info',
        `Đã khởi chạy tạo đề ${normalizedCount} câu ngầm trên server. Đợt câu đầu sẽ hiện ngay khi xong, bạn có thể đóng tab và mở lại bất cứ lúc nào.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Lỗi khi tạo đề trắc nghiệm.';
      onToast('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    if (userAnswers[questionId] !== undefined) return;
    const nextAnswers = { ...userAnswers, [questionId]: optionIndex };
    setUserAnswers(nextAnswers);

    // Persist answers immediately onto the server attempt so closing tab never loses progress
    if (activeAttemptId) {
      void persistAnswersPatch(activeAttemptId, nextAnswers, questions);
    }
  };

  const handleRetryWrong = () => {
    if (wrongQuestions.length === 0) return;
    setActiveAttemptId(null);
    setLocalQuestions(wrongQuestions);
    setUserAnswers({});
    setIsRetryMode(true);
    setHasSavedRetry(false);
    setShowHistory(false);
    onToast(
      'info',
      `Bắt đầu làm lại ${wrongQuestions.length} câu bạn đã trả lời sai.`
    );
  };

  const handleOpenAttempt = (attempt: QuizAttempt) => {
    notifiedCompletedRef.current.add(attempt.id);
    setActiveAttemptId(attempt.id);
    setLocalQuestions([]);
    setUserAnswers(attempt.userAnswers || {});
    setIsRetryMode(Boolean(attempt.isRetry));
    setShowHistory(false);
  };

  const processingHistoryCount = history.filter(
    (h) => h.status === 'processing'
  ).length;

  return (
    <div className="space-y-6">
      {/* Control Panel */}
      <form
        onSubmit={handleGenerateQuiz}
        className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/50 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Tạo đề trắc nghiệm AI (Chạy ngầm bền vững)
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Sinh đề theo từng đợt và tự động lưu vào Lịch sử dù bạn đóng tab
              trình duyệt
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 transition-colors"
          >
            {processingHistoryCount > 0 ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
            ) : (
              <History className="w-3.5 h-3.5" />
            )}
            Lịch sử ({history.length})
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5">
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Số lượng câu hỏi (5 – 100)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUESTION_COUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={`rounded-xl px-2.5 py-2 text-xs font-medium border transition-colors ${
                    count === n
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300'
                  }`}
                >
                  {n} câu
                </button>
              ))}
              <input
                type="number"
                min={5}
                max={100}
                value={count}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isNaN(val)) setCount(val);
                }}
                onBlur={() =>
                  setCount((prev) =>
                    Math.min(Math.max(Math.round(prev) || 10, 5), 100)
                  )
                }
                aria-label="Nhập số câu hỏi tùy ý"
                className="w-16 rounded-xl border border-zinc-200 bg-zinc-50/50 px-2.5 py-2 text-center text-xs font-medium text-zinc-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="lg:col-span-4">
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Độ khó
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {DIFFICULTIES.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setDifficulty(lvl)}
                  className={`rounded-xl py-2 text-xs font-medium border transition-colors ${
                    difficulty === lvl
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Chủ đề trọng tâm (tùy chọn)
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Bỏ trống để phủ đều..."
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none text-xs text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={coverAllDocs}
              onChange={(e) => setCoverAllDocs(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
            />
            <span>
              Phủ đều tất cả giáo trình ({readyDocs.length} file sẵn sàng)
            </span>
          </label>

          <button
            type="submit"
            disabled={
              submitting || isGeneratingInBackground || readyDocs.length === 0
            }
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 shadow-xs transition-colors"
          >
            {submitting || isGeneratingInBackground ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {submitting
              ? 'Đang khởi tạo tác vụ ngầm...'
              : isGeneratingInBackground
                ? `Đang sinh đề ngầm (${questions.length}/${targetQuestions} câu)...`
                : 'Tạo đề trắc nghiệm'}
          </button>
        </div>
      </form>

      {/* History Drawer/Section */}
      {showHistory && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/50 space-y-3">
          <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Lịch sử & Đề đang tạo ({history.length})
          </h4>
          {history.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center">
              Chưa có đề trắc nghiệm nào cho khóa học này.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {history.map((item) => {
                const isProcessing = item.status === 'processing';
                const isError = item.status === 'error';
                const answeredInItem = Object.keys(item.userAnswers || {}).length;
                const percent =
                  item.totalQuestions > 0
                    ? Math.round((item.correctCount / item.totalQuestions) * 100)
                    : 0;
                const wrongInAttempt = item.questions.filter(
                  (q) =>
                    item.userAnswers[q.id] !== undefined &&
                    item.userAnswers[q.id] !== q.correctIndex
                );

                return (
                  <div
                    key={item.id}
                    className="py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {isProcessing ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Đang tạo ngầm ({item.questions.length}/
                            {item.targetQuestions ?? item.totalQuestions} câu)
                          </span>
                        ) : isError ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            <AlertCircle className="w-3 h-3" />
                            Lỗi tạo đề
                          </span>
                        ) : answeredInItem === 0 ? (
                          <span className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">
                            Đề mới sẵn sàng ({item.totalQuestions} câu)
                          </span>
                        ) : (
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {item.correctCount}/{item.totalQuestions} câu (
                            {percent}%)
                          </span>
                        )}
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          {item.difficulty}
                        </span>
                        {item.isRetry && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                            Làm lại câu sai
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {new Date(item.createdAt).toLocaleString('vi-VN')}
                        {item.topic ? ` • Chủ đề: ${item.topic}` : ''}
                        {isProcessing && item.statusText
                          ? ` • ${item.statusText}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isProcessing && wrongInAttempt.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAttemptId(null);
                            setLocalQuestions(wrongInAttempt);
                            setUserAnswers({});
                            setIsRetryMode(true);
                            setHasSavedRetry(false);
                            setShowHistory(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Làm lại {wrongInAttempt.length} câu sai
                        </button>
                      )}
                      {!isError && (
                        <button
                          type="button"
                          onClick={() => handleOpenAttempt(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          {answeredInItem === 0 ? 'Làm bài ngay' : 'Xem lại'}
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Waiting for Batch 1 Banner */}
      {isGeneratingInBackground && questions.length === 0 && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6 text-center dark:border-indigo-900/60 dark:bg-indigo-950/30 space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400 mx-auto" />
          <p className="text-sm font-medium text-indigo-900 dark:text-indigo-200">
            {activeServerAttempt?.statusText ||
              `Đang khởi tạo ${targetQuestions} câu hỏi ngầm...`}
          </p>
          <p className="text-xs text-indigo-700/80 dark:text-indigo-300/80">
            Đợt câu hỏi đầu tiên sẽ hiện ra ngay sau vài giây. Bạn có thể đóng
            tab trình duyệt và quay lại sau, đề vẫn tự động hoàn thiện và lưu
            trong Lịch sử.
          </p>
        </div>
      )}

      {/* Active Quiz Area */}
      {questions.length > 0 && (
        <div className="space-y-5">
          {/* Progress & Score Bar */}
          <div className="sticky top-3 z-20 rounded-2xl border border-zinc-200 bg-white/95 p-4 shadow-sm backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/95">
            {isGeneratingInBackground && (
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/90 px-3 py-2 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    {activeServerAttempt?.statusText ||
                      `Đang sinh thêm câu hỏi ngầm: ${questions.length}/${targetQuestions} câu...`}
                  </span>
                </div>
                <span className="font-mono text-[11px]">
                  {questions.length}/{targetQuestions} câu
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Tiến độ: {answeredCount}/{questions.length} câu (
                  {progressPercent}%)
                </span>
                {coveredSourcesCount > 0 && readyDocs.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <FileText className="w-3 h-3" />
                    Đã phủ kiến thức từ {coveredSourcesCount}/{readyDocs.length}{' '}
                    giáo trình
                  </span>
                )}
                {isRetryMode && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                    Chế độ làm lại câu sai
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 text-xs font-medium">
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Đúng: {correctCount}
                </span>
                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                  <XCircle className="w-4 h-4" />
                  Sai: {wrongCount}
                </span>
                {wrongQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRetryWrong}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-600 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Làm lại câu sai ({wrongQuestions.length})
                  </button>
                )}
              </div>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {isQuizCompleted && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/80 px-3.5 py-2.5 text-xs text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200">
                <div className="flex items-center gap-2 font-medium">
                  <Trophy className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  Hoàn thành bài thi! Kết quả: {correctCount}/
                  {questions.length} câu đúng (
                  {Math.round((correctCount / questions.length) * 100)}%).
                </div>
                {savingAttempt && (
                  <span className="text-zinc-500">Đang đồng bộ lịch sử...</span>
                )}
              </div>
            )}
          </div>

          {/* Questions List */}
          <div className="space-y-4">
            {questions.map((q, qIdx) => {
              const selected = userAnswers[q.id];
              const isAnswered = selected !== undefined;

              return (
                <div
                  key={q.id}
                  className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/50 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h4 className="text-sm font-semibold leading-relaxed text-zinc-900 dark:text-zinc-100">
                      <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-lg bg-zinc-100 text-xs font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {qIdx + 1}
                      </span>
                      {q.question}
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    {q.options.map((opt, optIdx) => {
                      const isThisSelected = selected === optIdx;
                      const isCorrectOption = q.correctIndex === optIdx;

                      let styleClass =
                        'border-zinc-200 bg-zinc-50/40 text-zinc-800 hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-200 dark:hover:border-indigo-700';

                      if (isAnswered) {
                        if (isCorrectOption) {
                          styleClass =
                            'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-100';
                        } else if (isThisSelected && !isCorrectOption) {
                          styleClass =
                            'border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-600 dark:bg-rose-950/50 dark:text-rose-100';
                        } else {
                          styleClass =
                            'border-zinc-200/70 bg-zinc-50/20 text-zinc-400 dark:border-zinc-800/60 dark:text-zinc-500';
                        }
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          disabled={isAnswered}
                          onClick={() => handleSelectOption(q.id, optIdx)}
                          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-all ${styleClass}`}
                        >
                          <div className="flex items-start gap-3">
                            <span className="font-mono text-xs font-semibold mt-0.5 shrink-0">
                              {OPTION_LABELS[optIdx]}.
                            </span>
                            <span>{opt}</span>
                          </div>
                          {isAnswered && isCorrectOption && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          {isAnswered &&
                            isThisSelected &&
                            !isCorrectOption && (
                              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                            )}
                        </button>
                      );
                    })}
                  </div>

                  {isAnswered && (
                    <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-4 text-xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-300 space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                        <BookMarked className="w-3.5 h-3.5 text-indigo-500" />
                        Giải thích chi tiết
                      </div>
                      <p>{q.explanation}</p>
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600 border border-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-800">
                        <FileText className="w-3 h-3 text-indigo-500" />
                        Nguồn: {q.sourceFile}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
