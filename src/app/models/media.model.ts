import { Tag } from './tag.model';

export type MediaType = 'PHOTO' | 'VIDEO';
/**
 * UPLOADING: bytes not all sent; IMPORTING: a scan import is copying the file in; PROCESSING: thumbnails being
 * made; FAILED: see `processingError`.
 */
export type MediaStatus = 'UPLOADING' | 'IMPORTING' | 'PROCESSING' | 'READY' | 'FAILED';

/** Statuses that change on their own (the library polls items in these). */
export const PENDING_STATUSES: readonly MediaStatus[] = ['UPLOADING', 'IMPORTING', 'PROCESSING'];
export type TakenAtSource = 'EXIF' | 'FILE_MTIME' | 'FOLDER' | 'TAKEOUT' | 'UPLOAD' | 'MANUAL';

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
  /** Marked by the owner: covered until the viewer enters their PIN. */
  sensitive: boolean;
  /** Sensitive and sent without the PIN: `title`, `thumbUrl` and `clipUrl` are null. */
  locked: boolean;
  thumbUrl: string | null;
  /** Videos: a short silent clip to play while the pointer rests on the cell; null until made. */
  clipUrl: string | null;
  /** Trashed items only: when they are removed for good. */
  purgeAt: string | null;
}

/** A sensitive item as the server sends it while locked, for covering one that was loaded while unlocked. */
export function covered(item: MediaSummary): MediaSummary {
  return item.sensitive && !item.locked
    ? { ...item, locked: true, title: null, thumbUrl: null, clipUrl: null }
    : item;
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
  sensitive: boolean;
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
  /** Only items marked as sensitive. */
  sensitive?: boolean;
  /** List the trash instead of the library. */
  trash?: boolean;
}

/** One month with items ('yyyy-MM'). `cursor` lists from that month's newest item on. */
/**
 * One day of the library (household time zone): how many items match and a sample of them, newest first. The
 * sample is the same on every visit; the whole day is GET /media with from = to = date.
 */
export interface MediaDay {
  /** yyyy-MM-dd */
  date: string;
  count: number;
  items: MediaSummary[];
}

export interface MediaDaysPage {
  days: MediaDay[];
  /** Pass back as `cursor` for older days; null when there are none. */
  nextCursor: string | null;
}

export interface TimelineMonth {
  month: string;
  count: number;
  /** A GET /media/days cursor that starts at the month's newest day. */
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
  groups: SimilarGroup[];
}

export interface SimilarGroup {
  /** Set for a discarded suggestion; deleting the dismissal brings it back. */
  dismissalId: number | null;
  /** Every photo of the group; `photos` holds at most 50 of them. */
  mediaIds: string[];
  photos: SimilarPhoto[];
}

export interface SimilarPhoto {
  id: string;
  /** Sensitive and sent without the PIN: the names and `thumbUrl` are null, `tags` is empty. */
  locked: boolean;
  originalFilename: string | null;
  title: string | null;
  sizeBytes: number;
  mimeType: string;
  width: number | null;
  height: number | null;
  takenAt: string;
  /** yyyy-MM-dd in the household time zone, for the `from`/`to` filters. */
  day: string;
  ownerId: number;
  ownerName: string;
  /** Sorted by name. */
  tags: { id: number; name: string }[];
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
