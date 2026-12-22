import { Tag } from './tag.model';

export type MediaType = 'PHOTO' | 'VIDEO';
/**
 * UPLOADING: bytes not all sent; IMPORTING: a scan import is copying the file in; PROCESSING: thumbnails being
 * made; FAILED: see `processingError`.
 */
export type MediaStatus = 'UPLOADING' | 'IMPORTING' | 'PROCESSING' | 'READY' | 'FAILED';

/** Statuses that change on their own (the library polls items in these). */
export const PENDING_STATUSES: readonly MediaStatus[] = ['UPLOADING', 'IMPORTING', 'PROCESSING'];
export type TakenAtSource = 'EXIF' | 'FILE_MTIME' | 'FOLDER' | 'UPLOAD' | 'MANUAL';

/**
 * A library grid cell (photo-service MediaSummaryDto). `thumbUrl` is a presigned S3 URL (null until processed):
 * use it directly in `<img>`. `width`/`height` are upright and null until processed.
 */
export interface MediaSummary {
  id: string;
  type: MediaType;
  status: MediaStatus;
  /** UTC instant. */
  takenAt: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  title: string | null;
  ownerId: number;
  mine: boolean;
  thumbUrl: string | null;
  /** Trashed items only: when they are removed for good. */
  purgeAt: string | null;
}

export interface MediaPage {
  items: MediaSummary[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}

/** Everything about one item (photo-service MediaDetailDto). URLs are presigned and valid until `urlsExpireAt`. */
export interface MediaDetail {
  id: string;
  type: MediaType;
  status: MediaStatus;
  owner: { id: number; displayName: string };
  mine: boolean;
  /** True for the owner only (and never in the trash): only the owner changes tags and metadata. */
  canEdit: boolean;
  /** Owner or admin: may move it to the trash and restore it. */
  canTrash: boolean;
  deletedAt: string | null;
  purgeAt: string | null;
  originalFilename: string;
  sizeBytes: number;
  mimeType: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  takenAt: string;
  takenAtSource: TakenAtSource;
  cameraMake: string | null;
  cameraModel: string | null;
  lens: string | null;
  iso: number | null;
  fNumber: number | null;
  exposureTime: string | null;
  focalLength: number | null;
  latitude: number | null;
  longitude: number | null;
  /** Videos: ffprobe codec names, e.g. "h264", "hevc", "aac". */
  videoCodec: string | null;
  audioCodec: string | null;
  title: string | null;
  description: string | null;
  processingError: string | null;
  /** Sorted by name. */
  tags: Tag[];
  thumbUrl: string | null;
  previewUrl: string | null;
  originalUrl: string | null;
  /** READY videos: what `<video>` plays (the original, or an H.264 copy when browsers can't play it). */
  playbackUrl: string | null;
  urlsExpireAt: string | null;
  createdAt: string;
}

/** Library filters (`GET /media` query parameters). Empty values are left out of the request. */
export interface MediaFilter {
  q?: string;
  type?: MediaType;
  /** yyyy-MM-dd, inclusive, household time zone. */
  from?: string;
  to?: string;
  tags?: number[];
  tagMode?: 'any' | 'all';
  /** 'me', 'others' or a user id. */
  owner?: string;
  untagged?: boolean;
  /** Exact camera model (see MediaFacets). */
  camera?: string;
  hasLocation?: boolean;
  /** List the trash instead of the library. */
  trash?: boolean;
}

/** One month with items ('yyyy-MM'). `cursor` lists from that month's newest item on. */
export interface TimelineMonth {
  month: string;
  count: number;
  cursor: string;
}

/** Values to offer in the filters, limited to what the user can see. */
export interface MediaFacets {
  cameras: string[];
}

/** Photos that look alike, largest picture first (photo-service SimilarPhotosDto). */
export interface SimilarPhotos {
  /** May be more than `groups` holds. */
  totalGroups: number;
  groups: { photos: SimilarPhoto[] }[];
}

export interface SimilarPhoto {
  id: string;
  originalFilename: string;
  title: string | null;
  sizeBytes: number;
  mimeType: string;
  width: number | null;
  height: number | null;
  takenAt: string;
  ownerId: number;
  ownerName: string;
  thumbUrl: string | null;
}

/**
 * Owner edit. `title`/`description` are replaced each time (null or blank clears them); `takenAt` (an ISO instant)
 * changes only when present.
 */
export interface MediaUpdateRequest {
  title: string | null;
  description: string | null;
  takenAt?: string;
}

export interface MediaTagsRequest {
  tagIds: number[];
}

/** All-or-nothing: the caller must own every item. */
export interface BulkTagsRequest {
  mediaIds: string[];
  add: number[];
  remove: number[];
}

export const MEDIA_TITLE_MAX_LENGTH = 255;
export const MEDIA_DESCRIPTION_MAX_LENGTH = 4000;
