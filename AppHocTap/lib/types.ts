export interface ApiConfig {
  geminiKey: string;
  geminiModel: string;
  pineconeKey: string;
  pineconeIndex: string;
}

export type QuizDifficulty = 'Cơ bản' | 'Vận dụng' | 'Nâng cao';

export interface CourseDocument {
  id: string;
  courseId: string;
  fileName: string;
  fileSize: number;
  chunkCount: number;
  status: 'processing' | 'indexed' | 'error';
  progress?: number;
  statusText?: string;
  errorMessage?: string;
  jobId?: string;
  tempFilePath?: string;
  uploadedAt: string;
}

export interface Course {
  id: string;
  name: string;
  description?: string;
  namespace: string;
  createdAt: string;
  documents: CourseDocument[];
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceFile: string;
}

export interface QuizAttempt {
  id: string;
  courseId: string;
  createdAt: string;
  difficulty: QuizDifficulty;
  topic?: string;
  totalQuestions: number;
  targetQuestions?: number;
  correctCount: number;
  questions: QuizQuestion[];
  userAnswers: Record<string, number>;
  isRetry?: boolean;
  status?: 'processing' | 'completed' | 'error';
  jobId?: string;
  statusText?: string;
  warning?: string;
}

export interface BackgroundJob {
  id: string;
  type: 'upload' | 'quiz';
  courseId: string;
  targetId: string;
  title: string;
  status: 'processing' | 'completed' | 'error';
  progress: number;
  statusText: string;
  error?: string;
  currentCount?: number;
  totalCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoredCourseChunk {
  id: string;
  courseId: string;
  fileName: string;
  chunkIndex: number;
  text: string;
}
