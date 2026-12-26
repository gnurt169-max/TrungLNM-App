'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  KeyRound,
  Database,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import type { ApiConfig } from '@/lib/types';
import { buildApiHeaders } from '@/lib/client-api';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ApiConfig;
  isVerified: boolean;
  onSaveConfig: (config: ApiConfig, verified: boolean) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const SUGGESTED_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.5-pro',
] as const;

export function SettingsModal({
  isOpen,
  onClose,
  config,
  isVerified,
  onSaveConfig,
  onToast,
}: SettingsModalProps) {
  const [mounted, setMounted] = useState(false);
  const [geminiKey, setGeminiKey] = useState(config.geminiKey);
  const [geminiModel, setGeminiModel] = useState(
    config.geminiModel || 'gemini-3.5-flash-lite'
  );
  const [pineconeKey, setPineconeKey] = useState(config.pineconeKey);
  const [pineconeIndex, setPineconeIndex] = useState(
    config.pineconeIndex || 'local-study-quiz'
  );
  const [showGemini, setShowGemini] = useState(false);
  const [showPinecone, setShowPinecone] = useState(false);
  const [checking, setChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setGeminiKey(config.geminiKey);
      setGeminiModel(config.geminiModel || 'gemini-3.5-flash-lite');
      setPineconeKey(config.pineconeKey);
      setPineconeIndex(config.pineconeIndex || 'local-study-quiz');
      setStatusMessage(null);
    }
  }, [isOpen, config]);

  if (!isOpen || !mounted) return null;

  const currentDraft: ApiConfig = {
    geminiKey: geminiKey.trim(),
    geminiModel: geminiModel.trim() || 'gemini-3.5-flash-lite',
    pineconeKey: pineconeKey.trim(),
    pineconeIndex: pineconeIndex.trim() || 'local-study-quiz',
  };

  const handleInitIndex = async () => {
    if (!currentDraft.geminiKey || !currentDraft.pineconeKey) {
      const msg = 'Vui lòng nhập đầy đủ Gemini API Key và Pinecone API Key.';
      setStatusMessage({ type: 'error', text: msg });
      onToast('error', msg);
      return;
    }

    setChecking(true);
    setStatusMessage(null);

    try {
      const res = await fetch('/api/settings/init-index', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildApiHeaders(currentDraft),
        },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Kiểm tra kết nối thất bại.');
      }

      onSaveConfig(currentDraft, true);
      const successMsg =
        data.message || 'Đã kết nối và khởi tạo Index thành công!';
      setStatusMessage({ type: 'success', text: successMsg });
      onToast('success', successMsg);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Lỗi không xác định khi kiểm tra.';
      onSaveConfig(currentDraft, false);
      setStatusMessage({ type: 'error', text: errMsg });
      onToast('error', errMsg);
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const stillVerified =
      isVerified &&
      currentDraft.geminiKey === config.geminiKey &&
      currentDraft.geminiModel === config.geminiModel &&
      currentDraft.pineconeKey === config.pineconeKey &&
      currentDraft.pineconeIndex === config.pineconeIndex;

    onSaveConfig(currentDraft, stillVerified);
    onToast('info', 'Đã lưu cấu hình API vào máy (/data/config.json).');
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Cài đặt API & Vector DB
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Lưu vĩnh viễn trên máy (/data/config.json)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
            aria-label="Đóng cài đặt"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Gemini API Key
            </label>
            <div className="relative">
              <input
                type={showGemini ? 'text' : 'password'}
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3.5 py-2.5 pr-10 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={() => setShowGemini((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
                aria-label="Hiện/ẩn Gemini API Key"
              >
                {showGemini ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Gemini Model (Sinh câu hỏi)
            </label>
            <input
              type="text"
              value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)}
              placeholder="gemini-3.5-flash-lite"
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3.5 py-2.5 text-sm font-mono text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-indigo-400"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Gợi ý:
              </span>
              {SUGGESTED_GEMINI_MODELS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setGeminiModel(m)}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-mono border transition-colors ${
                    geminiModel === m
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Pinecone API Key
            </label>
            <div className="relative">
              <input
                type={showPinecone ? 'text' : 'password'}
                value={pineconeKey}
                onChange={(e) => setPineconeKey(e.target.value)}
                placeholder="pcsk_..."
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3.5 py-2.5 pr-10 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={() => setShowPinecone((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
                aria-label="Hiện/ẩn Pinecone API Key"
              >
                {showPinecone ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Pinecone Index Name
            </label>
            <div className="relative">
              <Database className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pineconeIndex}
                onChange={(e) => setPineconeIndex(e.target.value)}
                placeholder="local-study-quiz"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 pl-10 pr-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-indigo-400"
              />
            </div>
            <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              Nếu Index chưa tồn tại, hệ thống sẽ tự động tạo Serverless Index (768d, cosine, aws/us-east-1).
            </p>
          </div>

          {statusMessage && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs leading-relaxed ${
                statusMessage.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-3 border-t border-zinc-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={handleInitIndex}
              disabled={checking}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950 transition-colors"
            >
              {checking ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {checking ? 'Đang kiểm tra...' : 'Kiểm tra & Khởi tạo Index'}
            </button>

            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 transition-colors"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 transition-colors"
              >
                Lưu cấu hình
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
