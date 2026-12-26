import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BackgroundJob,
  Course,
  CourseDocument,
  QuizAttempt,
  StoredCourseChunk,
} from './types';

interface DatabaseSchema {
  courses: Course[];
  history: QuizAttempt[];
}

export const DATA_DIR = path.join(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const CHUNKS_DIR = path.join(DATA_DIR, 'chunks');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const JOBS_PATH = path.join(DATA_DIR, 'jobs.json');

export interface StoredSettingsConfig {
  geminiApiKey: string;
  geminiModel: string;
  pineconeApiKey: string;
  pineconeIndexName: string;
  verified?: boolean;
}

const DEFAULT_CONFIG: StoredSettingsConfig = {
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  pineconeApiKey: '',
  pineconeIndexName: 'local-study-quiz',
  verified: false,
};

const DEFAULT_DB: DatabaseSchema = {
  courses: [],
  history: [],
};

let dbWriteLock: Promise<void> = Promise.resolve();
let jobsWriteLock: Promise<void> = Promise.resolve();

export async function ensureUploadsDir(): Promise<string> {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  return UPLOADS_DIR;
}

async function ensureDbExists(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DB_PATH);
  } catch {
    await fs.writeFile(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2), 'utf-8');
  }
}

export async function readDb(): Promise<DatabaseSchema> {
  await ensureDbExists();
  const raw = await fs.readFile(DB_PATH, 'utf-8');
  try {
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    return {
      courses: Array.isArray(parsed.courses) ? parsed.courses : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return { ...DEFAULT_DB };
  }
}

async function mutateDb<T>(
  mutator: (db: DatabaseSchema) => T | Promise<T>
): Promise<T> {
  let result!: T;
  const nextWrite = dbWriteLock.then(async () => {
    const db = await readDb();
    result = await mutator(db);
    const tmpPath = `${DB_PATH}.${crypto.randomUUID().slice(0, 6)}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
    await fs.rename(tmpPath, DB_PATH);
  });
  dbWriteLock = nextWrite.catch(() => {});
  await nextWrite;
  return result;
}

export async function getCourses(): Promise<Course[]> {
  const db = await readDb();
  return db.courses.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function getCourseById(
  courseId: string
): Promise<Course | undefined> {
  const db = await readDb();
  return db.courses.find((c) => c.id === courseId);
}

export async function createCourse(
  name: string,
  description?: string
): Promise<Course> {
  return mutateDb((db) => {
    const id = crypto.randomUUID().slice(0, 8);
    const newCourse: Course = {
      id,
      name: name.trim(),
      description: description?.trim() || undefined,
      namespace: `course_${id}`,
      createdAt: new Date().toISOString(),
      documents: [],
    };
    db.courses.unshift(newCourse);
    return newCourse;
  });
}

export async function deleteCourse(courseId: string): Promise<Course | null> {
  const target = await mutateDb((db) => {
    const found = db.courses.find((c) => c.id === courseId);
    if (!found) return null;
    db.courses = db.courses.filter((c) => c.id !== courseId);
    db.history = db.history.filter((h) => h.courseId !== courseId);
    return found;
  });

  if (target) {
    // Clean up any leftover temp files & local chunks for this course
    for (const doc of target.documents) {
      if (doc.tempFilePath) {
        await fs.unlink(doc.tempFilePath).catch(() => {});
      }
    }
    await deleteCourseChunks(courseId);
    await removeJobsByCourse(courseId);
  }

  return target;
}

export async function addDocumentToCourse(
  courseId: string,
  doc: Omit<CourseDocument, 'id' | 'courseId' | 'uploadedAt'> & { id?: string }
): Promise<CourseDocument | null> {
  return mutateDb((db) => {
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) return null;

    const newDoc: CourseDocument = {
      ...doc,
      id: doc.id || crypto.randomUUID().slice(0, 12),
      courseId,
      uploadedAt: new Date().toISOString(),
    };

    course.documents.unshift(newDoc);
    return newDoc;
  });
}

export async function updateDocumentInCourse(
  courseId: string,
  docId: string,
  patch: Partial<Omit<CourseDocument, 'id' | 'courseId'>>
): Promise<CourseDocument | null> {
  return mutateDb((db) => {
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) return null;
    const doc = course.documents.find((d) => d.id === docId);
    if (!doc) return null;

    Object.assign(doc, patch);
    return { ...doc };
  });
}

export async function getDocumentById(
  courseId: string,
  docId: string
): Promise<CourseDocument | undefined> {
  const course = await getCourseById(courseId);
  return course?.documents.find((d) => d.id === docId);
}

export async function getHistoryByCourse(
  courseId: string
): Promise<QuizAttempt[]> {
  const db = await readDb();
  return db.history
    .filter((h) => h.courseId === courseId)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
}

export async function getQuizAttemptById(
  attemptId: string
): Promise<QuizAttempt | undefined> {
  const db = await readDb();
  return db.history.find((h) => h.id === attemptId);
}

export async function addQuizAttempt(
  attempt: Omit<QuizAttempt, 'id' | 'createdAt'> & { id?: string }
): Promise<QuizAttempt> {
  return mutateDb((db) => {
    const newAttempt: QuizAttempt = {
      ...attempt,
      id: attempt.id || crypto.randomUUID().slice(0, 12),
      createdAt: new Date().toISOString(),
    };
    db.history.unshift(newAttempt);
    return newAttempt;
  });
}

export async function updateQuizAttempt(
  attemptId: string,
  patch: Partial<Omit<QuizAttempt, 'id' | 'courseId'>>
): Promise<QuizAttempt | null> {
  return mutateDb((db) => {
    const target = db.history.find((h) => h.id === attemptId);
    if (!target) return null;
    Object.assign(target, patch);
    return { ...target };
  });
}

export async function readConfig(): Promise<StoredSettingsConfig> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredSettingsConfig>;
    return {
      geminiApiKey: parsed.geminiApiKey || '',
      geminiModel: parsed.geminiModel || 'gemini-3.5-flash-lite',
      pineconeApiKey: parsed.pineconeApiKey || '',
      pineconeIndexName: parsed.pineconeIndexName || 'local-study-quiz',
      verified: Boolean(parsed.verified),
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export async function writeConfig(config: StoredSettingsConfig): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpPath = `${CONFIG_PATH}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(config, null, 2), 'utf-8');
  await fs.rename(tmpPath, CONFIG_PATH);
}

// --- Persistent Background Jobs (/data/jobs.json) ---

async function ensureJobsExists(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(JOBS_PATH);
  } catch {
    await fs.writeFile(JOBS_PATH, '[]', 'utf-8');
  }
}

export async function readJobs(): Promise<BackgroundJob[]> {
  await ensureJobsExists();
  const raw = await fs.readFile(JOBS_PATH, 'utf-8');
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BackgroundJob[]) : [];
  } catch {
    return [];
  }
}

async function mutateJobs<T>(
  mutator: (jobs: BackgroundJob[]) => T | Promise<T>
): Promise<T> {
  let result!: T;
  const nextWrite = jobsWriteLock.then(async () => {
    const jobs = await readJobs();
    result = await mutator(jobs);
    // Keep last 100 jobs so jobs.json stays lightweight
    const trimmed = jobs.slice(0, 100);
    const tmpPath = `${JOBS_PATH}.${crypto.randomUUID().slice(0, 6)}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(trimmed, null, 2), 'utf-8');
    await fs.rename(tmpPath, JOBS_PATH);
  });
  jobsWriteLock = nextWrite.catch(() => {});
  await nextWrite;
  return result;
}

export async function getJobs(courseId?: string): Promise<BackgroundJob[]> {
  const jobs = await readJobs();
  const filtered = courseId
    ? jobs.filter((j) => j.courseId === courseId)
    : jobs;
  return filtered.sort(
    (a, b) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function getJobById(
  jobId: string
): Promise<BackgroundJob | undefined> {
  const jobs = await readJobs();
  return jobs.find((j) => j.id === jobId);
}

export async function upsertJob(
  job: Omit<BackgroundJob, 'createdAt' | 'updatedAt'> & {
    createdAt?: string;
    updatedAt?: string;
  }
): Promise<BackgroundJob> {
  return mutateJobs((jobs) => {
    const now = new Date().toISOString();
    const idx = jobs.findIndex((j) => j.id === job.id);
    if (idx >= 0) {
      const updated: BackgroundJob = {
        ...jobs[idx],
        ...job,
        updatedAt: now,
      };
      jobs[idx] = updated;
      return updated;
    }
    const created: BackgroundJob = {
      ...job,
      createdAt: job.createdAt || now,
      updatedAt: now,
    };
    jobs.unshift(created);
    return created;
  });
}

export async function updateJob(
  jobId: string,
  patch: Partial<Omit<BackgroundJob, 'id' | 'createdAt'>>
): Promise<BackgroundJob | null> {
  return mutateJobs((jobs) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target) return null;
    Object.assign(target, patch, { updatedAt: new Date().toISOString() });
    return { ...target };
  });
}

async function removeJobsByCourse(courseId: string): Promise<void> {
  await mutateJobs((jobs) => {
    const remaining = jobs.filter((j) => j.courseId !== courseId);
    jobs.splice(0, jobs.length, ...remaining);
  });
}

// --- Local Chunks Storage (/data/chunks/<courseId>.json) ---

function getCourseChunksPath(courseId: string): string {
  return path.join(CHUNKS_DIR, `${courseId}.json`);
}

export async function readCourseChunks(
  courseId: string
): Promise<StoredCourseChunk[]> {
  await fs.mkdir(CHUNKS_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(getCourseChunksPath(courseId), 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredCourseChunk[]) : [];
  } catch {
    return [];
  }
}

export async function appendCourseChunks(
  courseId: string,
  fileName: string,
  newChunks: StoredCourseChunk[]
): Promise<void> {
  await fs.mkdir(CHUNKS_DIR, { recursive: true });
  const existing = await readCourseChunks(courseId);
  // Replace any older chunks for the same fileName so retries never duplicate
  const filtered = existing.filter((c) => c.fileName !== fileName);
  const combined = [...filtered, ...newChunks];
  const targetPath = getCourseChunksPath(courseId);
  const tmpPath = `${targetPath}.${crypto.randomUUID().slice(0, 6)}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(combined), 'utf-8');
  await fs.rename(tmpPath, targetPath);
}

export async function deleteCourseChunks(courseId: string): Promise<void> {
  await fs.unlink(getCourseChunksPath(courseId)).catch(() => {});
}

// --- Stale Job Cleanup on Startup & Manual Cancel ---

const globalForStaleCleanup = globalThis as unknown as {
  __staleJobsCleaned?: boolean;
};

export async function markProcessingAsError(
  reason: string,
  courseId?: string
): Promise<number> {
  let affected = 0;

  await mutateDb((db) => {
    for (const course of db.courses) {
      if (courseId && course.id !== courseId) continue;
      for (const doc of course.documents) {
        if (doc.status === 'processing') {
          doc.status = 'error';
          doc.statusText = reason;
          doc.errorMessage = reason;
          affected++;
        }
      }
    }
    for (const attempt of db.history) {
      if (courseId && attempt.courseId !== courseId) continue;
      if (attempt.status === 'processing') {
        attempt.status = 'error';
        attempt.statusText = reason;
        attempt.warning = reason;
        affected++;
      }
    }
  });

  await mutateJobs((jobs) => {
    const now = new Date().toISOString();
    for (const job of jobs) {
      if (courseId && job.courseId !== courseId) continue;
      if (job.status === 'processing') {
        job.status = 'error';
        job.statusText = reason;
        job.error = reason;
        job.updatedAt = now;
        affected++;
      }
    }
  });

  return affected;
}

export async function cleanupStaleJobsOnStartup(): Promise<void> {
  if (globalForStaleCleanup.__staleJobsCleaned) return;
  globalForStaleCleanup.__staleJobsCleaned = true;
  await markProcessingAsError(
    'Tác vụ cũ bị gián đoạn khi server khởi động lại. Bấm "Thử lại" để chạy tiếp.'
  );
}

export async function cancelStuckJobs(courseId?: string): Promise<number> {
  return markProcessingAsError(
    'Đã hủy tác vụ đang chạy theo yêu cầu. Bấm "Thử lại" để chạy lại.',
    courseId
  );
}
