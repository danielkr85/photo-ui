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

/** File extensions the server accepts (photos only for now). */
export const ACCEPTED_EXTENSIONS = [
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
