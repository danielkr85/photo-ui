/** Where a scan reads files: the server's import folder, a folder on this computer, or an S3 bucket. */
export type ScanSource = 'LOCAL' | 'BROWSER' | 'S3';
export type ScanStatus = 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
/**
 * NEW: not in the library; IN_LIBRARY: same content as a library item; DUPLICATE_IN_SCAN: a copy of an earlier file
 * of this scan; TRASHED: in Google's trash when it was exported (Takeout); UNSUPPORTED: not a photo or video; ERROR: couldn't be read.
 */
export type ScanClassification =
  'NEW' | 'IN_LIBRARY' | 'DUPLICATE_IN_SCAN' | 'TRASHED' | 'UNSUPPORTED' | 'ERROR';
export type ImportStatus = 'NONE' | 'QUEUED' | 'IMPORTED' | 'FAILED';

export const SCAN_CLASSIFICATIONS: readonly ScanClassification[] = [
  'NEW',
  'IN_LIBRARY',
  'DUPLICATE_IN_SCAN',
  'TRASHED',
  'UNSUPPORTED',
  'ERROR',
];

export interface ScanReading {
  path: string;
  bytesRead: number;
  size: number;
  startedAt: string;
}

/** A scan and its tallies (photo-service ScanResponseDto). */
export interface Scan {
  id: number;
  source: ScanSource;
  /** LOCAL: server folder; BROWSER: picked folder's name; S3: s3://bucket/prefix. */
  root: string;
  bucket: string | null;
  prefix: string | null;
  status: ScanStatus;
  targetOwner: { id: number; displayName: string };
  filesFound: number;
  filesProcessed: number;
  /**
   * The file a running server or S3 scan is reading to hash it, or null. Every file is read in full, so one
   * large file can hold filesProcessed still for minutes.
   */
  reading: ScanReading | null;
  /** Every classification is present. */
  classifications: Record<ScanClassification, number>;
  /** Total size of the NEW items. */
  newBytes: number;
  /**
   * queued: on their way in, of which `uploading` still wait for the browser's upload (the rest wait for
   * processing). withoutPreview: imported, but processing failed (see Processing jobs).
   */
  imports: {
    queued: number;
    uploading: number;
    imported: number;
    withoutPreview: number;
    failed: number;
  };
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

/** Starts a scan (photo-service ScanRequestDto). Only the fields of the chosen source are sent. */
export interface ScanRequest {
  source: ScanSource;
  root?: string;
  bucket?: string;
  prefix?: string;
  targetOwnerId: number;
}

/** One file a browser scan found. `sha256` only for photos and videos; `error` if it couldn't be read. */
export interface ScanItemInput {
  path: string;
  size: number;
  lastModified: string | null;
  sha256?: string;
  error?: string;
}

/** A JSON file with its contents: a Google Takeout keeps the date and place of each photo in one. */
export interface ScanSidecarInput {
  path: string;
  content: string;
}

export interface ScanItem {
  id: number;
  /** Relative to the scan root (LOCAL, BROWSER) or the object key (S3). */
  path: string;
  sizeBytes: number;
  lastModified: string | null;
  sha256: string | null;
  classification: ScanClassification;
  matchedMediaId: string | null;
  /** The library copy is in the trash: the file here may be the last one that stays. */
  matchedInTrash: boolean;
  /** The capture time an imported file gets if it has no date of its own, and where it came from. */
  takenAt: string | null;
  takenAtSource: ScanDateSource | null;
  /** From a Google Takeout, for files without their own. */
  latitude: number | null;
  longitude: number | null;
  description: string | null;
  /** From the Locked Folder of Google Photos: becomes a sensitive item. */
  sensitive: boolean;
  matchedItemId: number | null;
  matchedPath: string | null;
  importStatus: ImportStatus;
  importedMediaId: string | null;
  error: string | null;
}

export interface ScanItemPage {
  items: ScanItem[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

/** Imports some NEW items, or all of them. */
export interface ScanImportRequest {
  itemIds?: number[];
  all?: boolean;
}

export interface ScanImportResult {
  queued: number;
  skipped: number;
}

/** Sub-folders of a folder below the server's import root; `path` is relative ('' = the root). */
export interface ImportFolder {
  path: string;
  /** null at the root. */
  parent: string | null;
  folders: string[];
}

/** Most items the API takes in one browser batch. */
export const SCAN_BATCH_SIZE = 1000;

/** Limits of one request with JSON files, and of one such file (characters). */
export const SIDECAR_BATCH_SIZE = 200;
export const SIDECAR_MAX_LENGTH = 100_000;

export const CLASSIFICATION_LABELS: Record<ScanClassification, string> = {
  NEW: 'New',
  IN_LIBRARY: 'In library',
  DUPLICATE_IN_SCAN: 'Duplicate in scan',
  TRASHED: "In Google's trash",
  UNSUPPORTED: 'Unsupported',
  ERROR: 'Errors',
};

/** File date (LOCAL, BROWSER) or what Google Photos had (Takeout), a saved modification-time tag, a year=/month=/day= folder, or when stored in S3. */
export type ScanDateSource = 'FILE_MTIME' | 'MTIME_TAG' | 'FOLDER' | 'STORED' | 'TAKEOUT';

export const DATE_SOURCE_LABELS: Record<ScanDateSource, string> = {
  FILE_MTIME: 'file date',
  MTIME_TAG: 'saved file date',
  FOLDER: 'folder date',
  STORED: 'date stored in S3',
  TAKEOUT: 'date in Google Photos',
};
