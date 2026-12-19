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
    thumbUrl: `https://bucket.example/derivatives/${id}/thumb.webp?sig=1`,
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
    title: null,
    description: null,
    processingError: null,
    tags: [],
    thumbUrl: `https://bucket.example/derivatives/${id}/thumb.webp?sig=1`,
    previewUrl: `https://bucket.example/derivatives/${id}/preview.webp?sig=1`,
    originalUrl: `https://bucket.example/originals/${id}.jpg?sig=1`,
    urlsExpireAt: '2026-12-19T15:44:00Z',
    createdAt: '2026-12-19T14:44:00Z',
    ...overrides,
  };
}
