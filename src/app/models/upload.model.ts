/** Starts an upload (photo-service UploadRequestDto). `mimeType` may be '' (the extension decides then). */
export interface UploadRequest {
  filename: string;
  size: number;
  mimeType: string;
  /** Lower-case hex SHA-256 of the whole file. */
  sha256: string;
  /** The file's last-modified instant: the capture time when the photo has no EXIF date. */
  lastModified: string | null;
}

/** Where to PUT each `partSize` chunk; keep every response's ETag header for completion. */
export interface UploadStart {
  mediaId: string;
  partSize: number;
  parts: { partNumber: number; url: string }[];
  expiresAt: string;
}

export interface UploadCompleteRequest {
  parts: { partNumber: number; etag: string }[];
}

/** Photo file extensions the server accepts. */
export const PHOTO_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.heic',
  '.heif',
  '.tif',
  '.tiff',
  '.bmp',
];

/** Camera RAW files, shown through the preview the camera embedded. */
export const RAW_EXTENSIONS = ['.dng', '.cr2', '.cr3', '.nef', '.arw', '.raf', '.orf', '.rw2'];

/** Video file extensions the server accepts. */
export const VIDEO_EXTENSIONS = ['.mp4', '.m4v', '.mov', '.3gp', '.avi', '.mkv', '.webm'];

/** Every extension the server accepts (mirrors photo-service MediaFormats). */
export const ACCEPTED_EXTENSIONS = [...PHOTO_EXTENSIONS, ...RAW_EXTENSIONS, ...VIDEO_EXTENSIONS];

/** Whether the server accepts a file of this name. */
export function isAcceptedFile(name: string): boolean {
  const lower = name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
