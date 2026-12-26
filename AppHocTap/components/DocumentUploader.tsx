'use client';

import { useRef, useState } from 'react';
import {
  UploadCloud,
  FileText,
  Presentation,
  CheckCircle2,
  Loader2,
  AlertCircle,
  RotateCcw,
  Ban,
} from 'lucide-react';
import type {
  ApiConfig,
  BackgroundJob,
  Course,
  CourseDocument,
} from '@/lib/types';
import { buildApiHeaders, formatBytes } from '@/lib/client-api';

interface DocumentUploaderProps {
  course: Course;
  apiConfig: ApiConfig;
  onDocumentsQueued: (docs: CourseDocument[], jobs: BackgroundJob[]) => void;
  onDocumentUpdated: (doc: CourseDocument, job?: BackgroundJob) => void;
  onCancelStuckJobs: () => Promise<void>;
  onRequireSettings: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function DocumentUploader({
  course,
  apiConfig,
  onDocumentsQueued,
  onDocumentUpdated,
  onCancelStuckJobs,
  onRequireSettings,
  onToast,
}: DocumentUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    if (!apiConfig.geminiKey || !apiConfig.pineconeKey) {
      onToast(
        'error',
        'Vui lòng cấu hình Gemini API Key và Pinecone API Key trước khi upload.'
      );
      onRequireSettings();
      return;
    }

    const validFiles = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase();
      return (
        lower.endsWith('.pdf') ||
        lower.endsWith('.docx') ||
        lower.endsWith('.pptx') ||
        f.type ===
          'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
    });

    if (validFiles.length === 0) {
      onToast('error', 'Chỉ hỗ trợ định dạng file PDF, DOCX, PPTX.');
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      for (const f of validFiles) {
        formData.append('files', f);
      }

      const res = await fetch(`/api/courses/${course.id}/upload`, {
        method: 'POST',
        headers: buildApiHeaders(apiConfig),
        body: formData,
      });

      const data = (await res.json()) as {
        ok?: boolean;
        documents?: CourseDocument[];
        jobs?: BackgroundJob[];
        error?: string;
      };

      if (!res.ok || !data.documents) {
        throw new Error(data.error || 'Không thể tiếp nhận file upload.');
      }

      onDocumentsQueued(data.documents, data.jobs || []);
      onToast(
        'info',
        `Đã đưa ${data.documents.length} file vào hàng đợi chạy ngầm. Bạn có thể đóng tab hoặc chuyển việc khác, server vẫn tự xử lý.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi upload giáo trình.';
      onToast('error', msg);
    } finally {
      setIsSubmitting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRetryDocument = async (docId: string) => {
    setRetryingDocId(docId);
    try {
      const res = await fetch(
        `/api/courses/${course.id}/documents/${docId}/retry`,
        {
          method: 'POST',
          headers: buildApiHeaders(apiConfig),
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        document?: CourseDocument;
        job?: BackgroundJob;
        error?: string;
      };
      if (!res.ok || !data.document) {
        throw new Error(data.error || 'Không thể thử lại tài liệu này.');
      }
      onDocumentUpdated(data.document, data.job);
      onToast('info', `Đã xếp hàng chạy lại "${data.document.fileName}".`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Lỗi khi thử lại xử lý file.';
      onToast('error', msg);
    } finally {
      setRetryingDocId(null);
    }
  };

  const processingCount = course.documents.filter(
    (d) => d.status === 'processing'
  ).length;
  const readyCount = course.documents.filter(
    (d) => d.status === 'indexed'
  ).length;

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => {
          if (!isSubmitting) fileInputRef.current?.click();
        }}
        className={`relative cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-all ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
            : 'border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/50 dark:hover:border-zinc-700'
        } ${isSubmitting ? 'pointer-events-none opacity-75' : ''}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />

        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
          {isSubmitting ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <UploadCloud className="w-5 h-5" />
          )}
        </div>
        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
          Kéo & thả nhiều file giáo trình vào đây
        </p>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Hỗ trợ file PDF, DOCX, PPTX — Xử lý chạy ngầm bền vững trên server
          local (namespace <span className="font-mono">{course.namespace}</span>)
        </p>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={(e) => {
            e.stopPropagation();
            fileInputRef.current?.click();
          }}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 transition-colors"
        >
          {isSubmitting ? 'Đang gửi file lên server...' : 'Chọn file từ máy tính'}
        </button>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Giáo trình trong khóa học ({readyCount}/{course.documents.length}{' '}
              sẵn sàng)
            </h3>
            {processingCount > 0 && (
              <>
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {processingCount} đang chạy ngầm
                </span>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={async () => {
                    setCancelling(true);
                    try {
                      await onCancelStuckJobs();
                    } finally {
                      setCancelling(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950 transition-colors"
                >
                  {cancelling ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Ban className="w-3 h-3" />
                  )}
                  Hủy / Xóa tác vụ treo
                </button>
              </>
            )}
          </div>
          <span className="text-xs font-mono text-zinc-400">
            ns: {course.namespace}
          </span>
        </div>

        {course.documents.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center">
            Chưa có tài liệu nào trong khóa học này.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {course.documents.map((doc) => {
              const lower = doc.fileName.toLowerCase();
              const isPptx = lower.endsWith('.pptx');
              const isPdf = lower.endsWith('.pdf');
              const extLabel = isPptx ? 'PPTX' : isPdf ? 'PDF' : 'DOCX';
              const progress = Math.min(
                Math.max(doc.progress ?? (doc.status === 'indexed' ? 100 : 0), 0),
                100
              );
              const is429Wait = Boolean(doc.statusText?.includes('429'));

              return (
                <div key={doc.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {isPptx ? (
                        <Presentation className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : (
                        <FileText
                          className={`w-4 h-4 shrink-0 ${
                            isPdf ? 'text-rose-500' : 'text-blue-500'
                          }`}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">
                            {doc.fileName}
                          </p>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${
                              isPptx
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                : isPdf
                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            }`}
                          >
                            {extLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {formatBytes(doc.fileSize)}
                          {doc.chunkCount > 0 ? ` • ${doc.chunkCount} chunks` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {doc.status === 'processing' && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                            is429Wait
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                          }`}
                        >
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Đang xử lý ngầm ({progress}%)
                        </span>
                      )}

                      {doc.status === 'indexed' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" />
                          Đã sẵn sàng
                        </span>
                      )}

                      {doc.status === 'error' && (
                        <>
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            <AlertCircle className="w-3 h-3" />
                            Lỗi
                          </span>
                          <button
                            type="button"
                            disabled={retryingDocId === doc.id}
                            onClick={() => void handleRetryDocument(doc.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                          >
                            {retryingDocId === doc.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            Thử lại
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {doc.status === 'processing' && (
                    <div className="space-y-1 pl-6">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            is429Wait ? 'bg-amber-500' : 'bg-indigo-600'
                          }`}
                          style={{ width: `${Math.max(progress, 4)}%` }}
                        />
                      </div>
                      {doc.statusText && (
                        <p
                          className={`text-[11px] ${
                            is429Wait
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {doc.statusText}
                        </p>
                      )}
                    </div>
                  )}

                  {doc.status === 'error' && (doc.errorMessage || doc.statusText) && (
                    <p className="pl-6 text-[11px] text-rose-600 dark:text-rose-400">
                      {doc.errorMessage || doc.statusText}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
