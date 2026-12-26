import type { ApiConfig } from './types';

const STORAGE_KEY = 'local_rag_quiz_api_config';
const VERIFIED_KEY = 'local_rag_quiz_api_verified';

export const DEFAULT_API_CONFIG: ApiConfig = {
  geminiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  pineconeKey: '',
  pineconeIndex: 'local-study-quiz',
};

export function loadApiConfig(): ApiConfig {
  if (typeof window === 'undefined') return DEFAULT_API_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_API_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ApiConfig>;
    return {
      geminiKey: parsed.geminiKey || '',
      geminiModel: parsed.geminiModel || 'gemini-3.5-flash-lite',
      pineconeKey: parsed.pineconeKey || '',
      pineconeIndex: parsed.pineconeIndex || 'local-study-quiz',
    };
  } catch {
    return DEFAULT_API_CONFIG;
  }
}

export function saveApiConfig(config: ApiConfig, verified?: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  if (typeof verified === 'boolean') {
    window.localStorage.setItem(VERIFIED_KEY, verified ? 'true' : 'false');
  }
}

export function loadApiVerified(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(VERIFIED_KEY) === 'true';
}

export function buildApiHeaders(config: ApiConfig): Record<string, string> {
  return {
    'x-gemini-key': config.geminiKey.trim(),
    'x-gemini-model': (config.geminiModel || 'gemini-3.5-flash-lite').trim(),
    'x-pinecone-key': config.pineconeKey.trim(),
    'x-pinecone-index': (config.pineconeIndex || 'local-study-quiz').trim(),
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
