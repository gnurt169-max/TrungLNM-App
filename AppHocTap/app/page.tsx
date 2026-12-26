'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Settings,
  BookOpen,
  FileUp,
  BrainCircuit,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type {
  ApiConfig,
  BackgroundJob,
  Course,
  CourseDocument,
  QuizAttempt,
} from '@/lib/types';
import {
  DEFAULT_API_CONFIG,
  buildApiHeaders,
  loadApiConfig,
  loadApiVerified,
  saveApiConfig,
} from '@/lib/client-api';
import { Sidebar } from '@/components/Sidebar';
import { SettingsModal } from '@/components/SettingsModal';
import { DocumentUploader } from '@/components/DocumentUploader';
import { QuizPanel } from '@/components/QuizPanel';
import { ToastContainer, type ToastItem } from '@/components/ToastContainer';

export default function HomePage() {
  const [apiConfig, setApiConfig] = useState<ApiConfig>(DEFAULT_API_CONFIG);
  const [isApiVerified, setIsApiVerified] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);

  const [courses, setCourses] = useState<Course[]>([]);
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'quiz' | 'docs'>('quiz');
  const [historyByCourse, setHistoryByCourse] = useState<
    Record<string, QuizAttempt[]>
  >({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = useCallback(
    (type: 'success' | 'error' | 'info', message: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Load saved API config (from /data/config.json + localStorage) & theme on mount
  useEffect(() => {
    const saved = loadApiConfig();
    const verified = loadApiVerified();
    setApiConfig(saved);
    setIsApiVerified(verified);

    const loadServerConfig = async () => {
      try {
        const res = await fetch('/api/settings');
        if (!res.ok) return;
        const data = (await res.json()) as {
          geminiApiKey?: string;
          geminiModel?: string;
          pineconeApiKey?: string;
          pineconeIndexName?: string;
          verified?: boolean;
        };
        if (data.geminiApiKey || data.pineconeApiKey || data.geminiModel) {
          const merged: ApiConfig = {
            geminiKey: data.geminiApiKey || saved.geminiKey || '',
            geminiModel:
              data.geminiModel || saved.geminiModel || 'gemini-3.5-flash-lite',
            pineconeKey: data.pineconeApiKey || saved.pineconeKey || '',
            pineconeIndex:
              data.pineconeIndexName ||
              saved.pineconeIndex ||
              'local-study-quiz',
          };
          const isVer = Boolean(data.verified);
          setApiConfig(merged);
          setIsApiVerified(isVer);
          saveApiConfig(merged, isVer);
        }
      } catch {
        // Fallback to localStorage already loaded above
      }
    };
    void loadServerConfig();

    const prefersDark =
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const savedTheme = window.localStorage.getItem('study_rag_theme');
    const darkActive = savedTheme ? savedTheme === 'dark' : prefersDark;
    setIsDark(darkActive);
    document.documentElement.classList.toggle('dark', darkActive);
  }, []);

  const handleToggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    window.localStorage.setItem('study_rag_theme', next ? 'dark' : 'light');
  };

  // Initial fetch of courses & background jobs
  useEffect(() => {
    const fetchInitial = async () => {
      try {
        const [coursesRes, jobsRes] = await Promise.all([
          fetch('/api/courses'),
          fetch('/api/jobs'),
        ]);
        const coursesData = (await coursesRes.json()) as { courses?: Course[] };
        const jobsData = (await jobsRes.json()) as { jobs?: BackgroundJob[] };

        const list = coursesData.courses || [];
        setCourses(list);
        setJobs(jobsData.jobs || []);
        if (list.length > 0) {
          setSelectedCourseId((prev) => prev ?? list[0].id);
        }
      } catch {
        addToast('error', 'Không thể tải danh sách khóa học.');
      } finally {
        setLoadingCourses(false);
      }
    };
    void fetchInitial();
  }, [addToast]);

  // Fetch history when selectedCourseId changes
  useEffect(() => {
    if (!selectedCourseId) return;
    const fetchHistory = async () => {
      try {
        const res = await fetch(`/api/courses/${selectedCourseId}/history`);
        const data = (await res.json()) as { history?: QuizAttempt[] };
        setHistoryByCourse((prev) => ({
          ...prev,
          [selectedCourseId]: data.history || [],
        }));
      } catch {
        // ignore silent load error
      }
    };
    void fetchHistory();
  }, [selectedCourseId]);

  // Determine whether any background job (upload or quiz) is currently running
  const activeJobsCount = useMemo(() => {
    const processingJobIds = new Set<string>();
    for (const j of jobs) {
      if (j.status === 'processing') processingJobIds.add(j.id);
    }
    for (const c of courses) {
      for (const d of c.documents) {
        if (d.status === 'processing') {
          processingJobIds.add(d.jobId || d.id);
        }
      }
    }
    for (const attempts of Object.values(historyByCourse)) {
      for (const a of attempts) {
        if (a.status === 'processing') {
          processingJobIds.add(a.jobId || a.id);
        }
      }
    }
    return processingJobIds.size;
  }, [courses, historyByCourse, jobs]);

  // Automatic 2-second polling while any background job is running; stops automatically when idle
  useEffect(() => {
    if (activeJobsCount === 0) return;

    const poll = async () => {
      try {
        const requests: Promise<Response>[] = [
          fetch('/api/courses'),
          fetch('/api/jobs'),
        ];
        if (selectedCourseId) {
          requests.push(fetch(`/api/courses/${selectedCourseId}/history`));
        }

        const responses = await Promise.all(requests);
        const coursesData = (await responses[0].json()) as {
          courses?: Course[];
        };
        const jobsData = (await responses[1].json()) as {
          jobs?: BackgroundJob[];
        };

        if (coursesData.courses) {
          setCourses(coursesData.courses);
        }
        if (jobsData.jobs) {
          setJobs(jobsData.jobs);
        }
        if (selectedCourseId && responses[2]) {
          const histData = (await responses[2].json()) as {
            history?: QuizAttempt[];
          };
          if (histData.history) {
            setHistoryByCourse((prev) => ({
              ...prev,
              [selectedCourseId]: histData.history!,
            }));
          }
        }
      } catch {
        // Keep polling on transient network blip
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 2000);

    return () => window.clearInterval(timer);
  }, [activeJobsCount, selectedCourseId]);

  const handleSaveApiConfig = (nextConfig: ApiConfig, verified: boolean) => {
    setApiConfig(nextConfig);
    setIsApiVerified(verified);
    saveApiConfig(nextConfig, verified);

    void fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        geminiApiKey: nextConfig.geminiKey,
        geminiModel: nextConfig.geminiModel,
        pineconeApiKey: nextConfig.pineconeKey,
        pineconeIndexName: nextConfig.pineconeIndex,
        verified,
      }),
    }).catch(() => {
      addToast('error', 'Không thể lưu cấu hình xuống /data/config.json.');
    });
  };

  const handleCreateCourse = async (name: string, description?: string) => {
    const res = await fetch('/api/courses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description }),
    });
    const data = (await res.json()) as { course?: Course; error?: string };
    if (!res.ok || !data.course) {
      addToast('error', data.error || 'Không thể tạo khóa học.');
      return;
    }
    setCourses((prev) => [data.course!, ...prev]);
    setSelectedCourseId(data.course.id);
    setActiveTab('docs');
    addToast('success', `Đã tạo khóa học "${data.course.name}".`);
  };

  const handleDeleteCourse = async (courseId: string) => {
    const res = await fetch(`/api/courses/${courseId}`, {
      method: 'DELETE',
      headers: apiConfig.pineconeKey ? buildApiHeaders(apiConfig) : {},
    });
    const data = (await res.json()) as {
      ok?: boolean;
      warning?: string | null;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      addToast('error', data.error || 'Không thể xóa khóa học.');
      return;
    }

    setCourses((prev) => {
      const remaining = prev.filter((c) => c.id !== courseId);
      if (selectedCourseId === courseId) {
        setSelectedCourseId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
    setJobs((prev) => prev.filter((j) => j.courseId !== courseId));

    if (data.warning) {
      addToast('info', data.warning);
    } else {
      addToast('success', 'Đã xóa khóa học và dọn sạch namespace Pinecone.');
    }
  };

  const handleDocumentsQueued = (
    courseId: string,
    newDocs: CourseDocument[],
    newJobs: BackgroundJob[]
  ) => {
    setCourses((prev) =>
      prev.map((c) =>
        c.id === courseId ? { ...c, documents: [...newDocs, ...c.documents] } : c
      )
    );
    setJobs((prev) => [...newJobs, ...prev]);
  };

  const handleDocumentUpdated = (
    courseId: string,
    updatedDoc: CourseDocument,
    updatedJob?: BackgroundJob
  ) => {
    setCourses((prev) =>
      prev.map((c) =>
        c.id === courseId
          ? {
              ...c,
              documents: c.documents.map((d) =>
                d.id === updatedDoc.id ? updatedDoc : d
              ),
            }
          : c
      )
    );
    if (updatedJob) {
      setJobs((prev) => [
        updatedJob,
        ...prev.filter((j) => j.id !== updatedJob.id),
      ]);
    }
  };

  const handleQuizStarted = (
    courseId: string,
    attempt: QuizAttempt,
    job: BackgroundJob
  ) => {
    setHistoryByCourse((prev) => ({
      ...prev,
      [courseId]: [attempt, ...(prev[courseId] || [])],
    }));
    setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
  };

  const handleHistoryAdded = (courseId: string, attempt: QuizAttempt) => {
    setHistoryByCourse((prev) => ({
      ...prev,
      [courseId]: [attempt, ...(prev[courseId] || [])],
    }));
  };

  const handleHistoryUpdated = (courseId: string, updated: QuizAttempt) => {
    setHistoryByCourse((prev) => ({
      ...prev,
      [courseId]: (prev[courseId] || []).map((h) =>
        h.id === updated.id ? updated : h
      ),
    }));
  };

  const handleCancelStuckJobs = async (courseId?: string) => {
    try {
      const qs = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
      const res = await fetch(`/api/jobs${qs}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error('Không thể hủy các tác vụ đang treo.');
      }

      const [coursesRes, jobsRes] = await Promise.all([
        fetch('/api/courses'),
        fetch('/api/jobs'),
      ]);
      const coursesData = (await coursesRes.json()) as { courses?: Course[] };
      const jobsData = (await jobsRes.json()) as { jobs?: BackgroundJob[] };
      if (coursesData.courses) setCourses(coursesData.courses);
      if (jobsData.jobs) setJobs(jobsData.jobs);

      if (selectedCourseId) {
        const histRes = await fetch(`/api/courses/${selectedCourseId}/history`);
        const histData = (await histRes.json()) as { history?: QuizAttempt[] };
        if (histData.history) {
          setHistoryByCourse((prev) => ({
            ...prev,
            [selectedCourseId]: histData.history!,
          }));
        }
      }

      addToast(
        'info',
        'Đã hủy các tác vụ bị treo. Bạn có thể bấm "Thử lại" ngay.'
      );
    } catch (err) {
      addToast(
        'error',
        err instanceof Error ? err.message : 'Lỗi khi hủy tác vụ treo.'
      );
    }
  };

  const selectedCourse =
    courses.find((c) => c.id === selectedCourseId) || null;
  const isConfigured = Boolean(
    apiConfig.geminiKey && apiConfig.pineconeKey && isApiVerified
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      <Sidebar
        courses={courses}
        selectedCourseId={selectedCourseId}
        onSelectCourse={(id) => setSelectedCourseId(id)}
        onCreateCourse={handleCreateCourse}
        onDeleteCourse={handleDeleteCourse}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar with Background Job Badge & API Settings Button */}
        <header className="h-14 border-b border-zinc-200/80 bg-white/70 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3 dark:border-zinc-800/80 dark:bg-zinc-950/60">
          <div className="min-w-0">
            {selectedCourse ? (
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  {selectedCourse.name}
                </h2>
                {selectedCourse.description && (
                  <span className="hidden lg:inline truncate text-xs text-zinc-500 dark:text-zinc-400">
                    — {selectedCourse.description}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-sm text-zinc-500 dark:text-zinc-400">
                Chọn hoặc tạo khóa học để bắt đầu
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeJobsCount > 0 && (
              <button
                type="button"
                onClick={() => void handleCancelStuckJobs()}
                title="Bấm để hủy / xóa các tác vụ đang bị treo"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 dark:border-indigo-900/60 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-rose-950/60 dark:hover:text-rose-300 transition-colors"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {activeJobsCount} tác vụ chạy ngầm • Hủy treo
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
            >
              <Settings className="w-3.5 h-3.5 text-zinc-500" />
              <span>Cài đặt API</span>
              {isConfigured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  Đã kết nối
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                  <AlertCircle className="w-3 h-3" />
                  Chưa cấu hình
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-5xl w-full mx-auto">
          {loadingCourses ? (
            <div className="flex items-center justify-center py-20 text-zinc-500">
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              <span className="text-sm">Đang tải dữ liệu khóa học...</span>
            </div>
          ) : !selectedCourse ? (
            <div className="rounded-2xl border border-dashed border-zinc-200 bg-white/60 p-10 text-center dark:border-zinc-800 dark:bg-zinc-900/30 mt-6">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <BookOpen className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Chào mừng đến với StudyRAG AI
              </h3>
              <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                Hãy cấu hình API Key ở góc trên bên phải, sau đó tạo một khóa
                học ở thanh bên trái và tải lên giáo trình (.pdf, .docx, .pptx)
                để AI sinh đề trắc nghiệm cho bạn.
              </p>
              {!isConfigured && (
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 transition-colors"
                >
                  <Settings className="w-4 h-4" />
                  Cài đặt API ngay
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Sub-navigation Tabs */}
              <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100/70 p-1 dark:border-zinc-800 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setActiveTab('quiz')}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
                    activeTab === 'quiz'
                      ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  <BrainCircuit className="w-4 h-4" />
                  Tạo & Làm bài Trắc nghiệm
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('docs')}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
                    activeTab === 'docs'
                      ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  <FileUp className="w-4 h-4" />
                  Giáo trình ({selectedCourse.documents.length})
                  {selectedCourse.documents.some(
                    (d) => d.status === 'processing'
                  ) && (
                    <Loader2 className="w-3 h-3 animate-spin text-indigo-500" />
                  )}
                </button>
              </div>

              {activeTab === 'docs' ? (
                <DocumentUploader
                  course={selectedCourse}
                  apiConfig={apiConfig}
                  onDocumentsQueued={(docs, newJobs) =>
                    handleDocumentsQueued(selectedCourse.id, docs, newJobs)
                  }
                  onDocumentUpdated={(doc, job) =>
                    handleDocumentUpdated(selectedCourse.id, doc, job)
                  }
                  onCancelStuckJobs={() =>
                    handleCancelStuckJobs(selectedCourse.id)
                  }
                  onRequireSettings={() => setIsSettingsOpen(true)}
                  onToast={addToast}
                />
              ) : (
                <QuizPanel
                  course={selectedCourse}
                  apiConfig={apiConfig}
                  history={historyByCourse[selectedCourse.id] || []}
                  onQuizStarted={(attempt, job) =>
                    handleQuizStarted(selectedCourse.id, attempt, job)
                  }
                  onHistoryAdded={(attempt) =>
                    handleHistoryAdded(selectedCourse.id, attempt)
                  }
                  onHistoryUpdated={(attempt) =>
                    handleHistoryUpdated(selectedCourse.id, attempt)
                  }
                  onRequireSettings={() => setIsSettingsOpen(true)}
                  onToast={addToast}
                />
              )}
            </div>
          )}
        </main>
      </div>

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        config={apiConfig}
        isVerified={isApiVerified}
        onSaveConfig={handleSaveApiConfig}
        onToast={addToast}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
