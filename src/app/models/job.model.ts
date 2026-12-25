export type JobStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';

/** Background work on one item (photo-service JobDto). */
export interface Job {
  id: number;
  mediaId: string;
  kind: 'PROCESS' | 'IMPORT' | 'CLIP' | 'PLAYBACK';
  status: JobStatus;
  attempts: number;
  error: string | null;
  originalFilename: string;
  ownerName: string;
  /** When a PENDING job is due. */
  runAfter: string;
  updatedAt: string;
}

export interface JobPage {
  items: Job[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
  /** PENDING, RUNNING and FAILED are always present. */
  counts: Partial<Record<JobStatus, number>>;
}

/** One attempt at a job (photo-service JobAttemptDto). */
export interface JobAttempt {
  attempt: number;
  startedAt: string;
  finishedAt: string;
  /** RETRY: failed, and the job will be tried again. */
  outcome: 'DONE' | 'RETRY' | 'FAILED';
  /** Where it failed (download, resize, probe...), or the last stage when it succeeded. */
  stage: string | null;
  error: string | null;
  /** The tool's command and output, or the exception, plus warnings. */
  detail: string | null;
  durationMs: number;
  /** Milliseconds per stage, in processing order. */
  timings: Record<string, number>;
  bytesDownloaded: number;
  bytesUploaded: number;
}

/** Everything about one job (photo-service JobDetailDto). */
export interface JobDetail {
  id: number;
  kind: 'PROCESS' | 'IMPORT' | 'CLIP' | 'PLAYBACK';
  status: JobStatus;
  attempts: number;
  error: string | null;
  runAfter: string;
  createdAt: string;
  updatedAt: string;
  mediaId: string;
  originalFilename: string;
  mediaType: 'PHOTO' | 'VIDEO';
  mimeType: string;
  sizeBytes: number;
  mediaStatus: string;
  ownerName: string;
  inTrash: boolean;
  /** Set when a scan imported the file. */
  scanId: number | null;
  sourcePath: string | null;
  /** Newest first. */
  history: JobAttempt[];
}

/** How processing is going (photo-service JobStatsDto). */
export interface JobStats {
  workers: number;
  pending: number;
  running: number;
  failed: number;
  doneLastHour: number;
  doneLast24h: number;
  failedLast24h: number;
  byType: { type: 'PHOTO' | 'VIDEO'; count: number; averageMs: number }[];
  /** Average milliseconds per stage over the last 24 hours, in processing order. */
  averageStageMs: Record<string, number>;
  /** Minutes to finish the queue at the last hour's pace; null if nothing finished in that hour. */
  etaMinutes: number | null;
}
