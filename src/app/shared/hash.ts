import { createSHA256 } from 'hash-wasm';

const CHUNK = 8 * 1024 * 1024;

/**
 * SHA-256 of a file as lower-case hex, read in chunks so multi-gigabyte files never sit in memory. Yields to the
 * event loop between chunks to keep the page responsive. `onProgress` gets 0..1; `cancelled` is polled per chunk.
 */
export async function sha256File(
  file: Blob,
  onProgress: (fraction: number) => void = () => {},
  cancelled: () => boolean = () => false,
): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    if (cancelled()) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    const buffer = await file.slice(offset, offset + CHUNK).arrayBuffer();
    hasher.update(new Uint8Array(buffer));
    onProgress(Math.min(1, (offset + buffer.byteLength) / file.size));
  }
  onProgress(1);
  return hasher.digest('hex');
}
