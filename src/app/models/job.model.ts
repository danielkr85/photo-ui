export type JobStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';

/** Background work on one item (photo-service JobDto). */
export interface Job {
  id: number;
  mediaId: string;
  kind: 'PROCESS' | 'IMPORT';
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
