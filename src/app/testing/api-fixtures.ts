import { Scan, ScanItem } from '../models/scan.model';
import { MediaDetail, MediaSummary } from '../models/media.model';
import { Tag } from '../models/tag.model';
import { Group } from '../models/group.model';
import { User } from '../models/user.model';

const STAMP = '2026-11-09T14:32:58';

export function user(id: number, displayName: string, overrides: Partial<User> = {}): User {
  return {
    id,
    email: `${displayName.toLowerCase()}@example.com`,
    displayName,
    role: 'USER',
    enabled: true,
    passwordLogin: false,
    googleLinked: true,
    pinSet: false,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

export function group(
  id: number,
  name: string,
  members: User[] = [],
  overrides: Partial<Group> = {},
): Group {
  return {
    id,
    name,
    description: null,
    members: members.map(({ id, email, displayName }) => ({ id, email, displayName })),
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

export const validationError = (fields: { field: string; message: string }[]) => ({
  timestamp: STAMP,
  status: 400,
  error: 'Bad Request',
  message: 'Validation failed',
  path: '/api/v1/x',
  fields,
});

export function tag(
  id: number,
  name: string,
  sharedWith: { id: number; name: string }[] = [],
): Tag {
  return { id, name, sharedWith };
}

export function mediaSummary(id: string, overrides: Partial<MediaSummary> = {}): MediaSummary {
  return {
    id,
    type: 'PHOTO',
    status: 'READY',
    takenAt: '2021-06-01T10:15:30Z',
    width: 4032,
    height: 3024,
    durationMs: null,
    title: null,
    ownerId: 2,
    mine: true,
    sensitive: false,
    locked: false,
    thumbUrl: `https://bucket.example/derivatives/${id}/thumb.webp?sig=1`,
    clipUrl: null,
    purgeAt: null,
    ...overrides,
  };
}

export function mediaDetail(id: string, overrides: Partial<MediaDetail> = {}): MediaDetail {
  return {
    id,
    type: 'PHOTO',
    status: 'READY',
    owner: { id: 2, displayName: 'Alice' },
    mine: true,
    canEdit: true,
    canTrash: true,
    sensitive: false,
    deletedAt: null,
    purgeAt: null,
    originalFilename: 'IMG_0042.JPG',
    sizeBytes: 2_483_112,
    mimeType: 'image/jpeg',
    width: 4032,
    height: 3024,
    durationMs: null,
    takenAt: '2021-06-01T10:15:30Z',
    takenAtSource: 'EXIF',
    cameraMake: 'Apple',
    cameraModel: 'iPhone 13',
    lens: null,
    iso: 50,
    fNumber: 1.6,
    exposureTime: '1/1124',
    focalLength: 5.1,
    latitude: null,
    longitude: null,
    videoCodec: null,
    audioCodec: null,
    title: null,
    description: null,
    processingError: null,
    tags: [],
    thumbUrl: `https://bucket.example/derivatives/${id}/thumb.webp?sig=1`,
    previewUrl: `https://bucket.example/derivatives/${id}/preview.webp?sig=1`,
    originalUrl: `https://bucket.example/originals/${id}.jpg?sig=1`,
    playbackUrl: null,
    urlsExpireAt: '2026-12-19T15:44:00Z',
    createdAt: '2026-12-19T14:44:00Z',
    ...overrides,
  };
}

export function scan(id: number, overrides: Partial<Scan> = {}): Scan {
  return {
    id,
    source: 'LOCAL',
    root: '/import/old-laptop',
    bucket: null,
    prefix: null,
    status: 'COMPLETED',
    targetOwner: { id: 2, displayName: 'Alice' },
    filesFound: 4,
    filesProcessed: 4,
    reading: null,
    classifications: { NEW: 2, IN_LIBRARY: 1, DUPLICATE_IN_SCAN: 1, UNSUPPORTED: 0, ERROR: 0 },
    newBytes: 2_000_000,
    imports: { queued: 0, uploading: 0, imported: 0, withoutPreview: 0, failed: 0 },
    error: null,
    startedAt: '2026-12-19T14:00:00Z',
    finishedAt: '2026-12-19T14:01:00Z',
    ...overrides,
  };
}

export function scanItem(id: number, path: string, overrides: Partial<ScanItem> = {}): ScanItem {
  return {
    id,
    path,
    sizeBytes: 11,
    lastModified: '2020-02-02T02:02:02Z',
    sha256: 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9',
    classification: 'NEW',
    matchedMediaId: null,
    matchedInTrash: false,
    takenAt: null,
    takenAtSource: null,
    matchedItemId: null,
    matchedPath: null,
    importStatus: 'NONE',
    importedMediaId: null,
    error: null,
    ...overrides,
  };
}
