'use client';

import { useState } from 'react';
import {
  BookOpen,
  Plus,
  Trash2,
  FolderOpen,
  Sun,
  Moon,
  Loader2,
  Check,
  X,
} from 'lucide-react';
import type { Course } from '@/lib/types';

interface SidebarProps {
  courses: Course[];
  selectedCourseId: string | null;
  onSelectCourse: (courseId: string) => void;
  onCreateCourse: (name: string, description?: string) => Promise<void>;
  onDeleteCourse: (courseId: string) => Promise<void>;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function Sidebar({
  courses,
  selectedCourseId,
  onSelectCourse,
  onCreateCourse,
  onDeleteCourse,
  isDark,
  onToggleTheme,
}: SidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreateCourse(newName.trim(), newDesc.trim() || undefined);
      setNewName('');
      setNewDesc('');
      setIsCreating(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async (courseId: string) => {
    setDeletingId(courseId);
    try {
      await onDeleteCourse(courseId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <aside className="w-full md:w-72 shrink-0 border-b md:border-b-0 md:border-r border-zinc-200 bg-white/80 dark:border-zinc-800/80 dark:bg-zinc-950/60 flex flex-col">
      <div className="p-4 border-b border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              StudyRAG AI
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Local Quiz Builder
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors"
          title={isDark ? 'Chuyển sang Light mode' : 'Chuyển sang Dark mode'}
          aria-label="Đổi giao diện Sáng/Tối"
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={() => setIsCreating((v) => !v)}
          className="w-full flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800/80 transition-colors"
        >
          <Plus className="w-4 h-4" />
          Tạo khóa học mới
        </button>

        {isCreating && (
          <form
            onSubmit={handleCreateSubmit}
            className="mt-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-xs space-y-2.5 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tên môn học (vd: Mạng máy tính)"
              autoFocus
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm text-zinc-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Mô tả ngắn (tùy chọn)"
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsCreating(false);
                  setNewName('');
                  setNewDesc('');
                }}
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!newName.trim() || submitting}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3 h-3 animate-spin" />}
                Tạo
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-1">
        <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
          Khóa học ({courses.length})
        </div>

        {courses.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-200 p-4 text-center dark:border-zinc-800">
            <FolderOpen className="w-6 h-6 mx-auto text-zinc-300 dark:text-zinc-600 mb-1.5" />
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Chưa có khóa học nào. Hãy tạo khóa học đầu tiên!
            </p>
          </div>
        ) : (
          courses.map((course) => {
            const isSelected = course.id === selectedCourseId;
            const isConfirming = confirmDeleteId === course.id;
            const isDeleting = deletingId === course.id;

            return (
              <div
                key={course.id}
                className={`group flex items-center justify-between rounded-xl px-2.5 py-2 transition-colors ${
                  isSelected
                    ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200'
                    : 'text-zinc-700 hover:bg-zinc-100/80 dark:text-zinc-300 dark:hover:bg-zinc-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectCourse(course.id)}
                  className="flex-1 text-left min-w-0 pr-2"
                >
                  <p className="truncate text-sm font-medium">{course.name}</p>
                  <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {course.documents.length} giáo trình
                  </p>
                </button>

                {isConfirming ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => handleConfirmDelete(course.id)}
                      className="rounded-md bg-rose-600 p-1 text-white hover:bg-rose-700 disabled:opacity-50"
                      title="Xác nhận xóa khóa học & namespace Pinecone"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-md bg-zinc-200 p-1 text-zinc-700 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-300"
                      title="Hủy xóa"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(course.id)}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 transition-all"
                    title="Xóa khóa học"
                    aria-label={`Xóa khóa học ${course.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
