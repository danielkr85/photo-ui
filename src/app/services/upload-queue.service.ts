import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, last, Subject, takeUntil, tap, throwError, timeout } from 'rxjs';
import { apiErrorMessage, isApiError } from '../models/api-error.model';
import { isAcceptedFile, UploadStart } from '../models/upload.model';
import { sha256File } from '../shared/hash';
import { AuthService } from './auth.service';
import { AdminScanService } from './scan.service';
import { UploadService } from './upload.service';

export type UploadState =
  'queued' | 'hashing' | 'uploading' | 'completing' | 'done' | 'duplicate' | 'failed' | 'cancelled';

export interface UploadItem {
  id: number;
  file: File;
  state: UploadState;
  /** 0..1 within the current state (hashing or uploading). */
  progress: number;
  message: string | null;
  /** The new item (done) or the existing one (duplicate, if visible). */
  mediaId: string | null;
  /** Set for an admin importing a browser-scan item: the hash is known and the scan starts the upload. */
  scanImport?: ScanImport;
}

/** A file found by a browser scan, uploaded for the scan's owner. */
export interface ScanImport {
  scanId: number;
  itemId: number;
  sha256: string;
}

/** Parts sent at once per file. */
const PARALLEL_PARTS = 4;
/** Attempts per part before the file fails. */
const PART_ATTEMPTS = 3;
/**
 * A part with no progress and no answer for this long is abandoned and sent again (one of its attempts). A
 * connection can go quiet without failing, after a network change or sleep, and would otherwise wait forever.
 */
export const PART_STALL_MS = 60_000;

class PartStalledError extends Error {
  constructor() {
    super('The upload stopped making progress. Check your connection and retry.');
  }
}

/**
 * The upload queue. Root-provided so uploads keep going while the user browses; one file at a time (hash, then
 * parts in parallel straight to S3, then complete). Cleared when the user signs out.
 */
@Injectable({ providedIn: 'root' })
export class UploadQueueService {
  private readonly uploads = inject(UploadService);
  private readonly auth = inject(AuthService);
  private readonly scans = inject(AdminScanService);

  private nextId = 1;
  private running = false;
  private readonly cancel$ = new Map<number, Subject<void>>();

  readonly items = signal<UploadItem[]>([]);
  readonly active = computed(() =>
    this.items().some((i) => ['queued', 'hashing', 'uploading', 'completing'].includes(i.state)),
  );
  readonly counts = computed(() => {
    const items = this.items();
    const count = (...states: UploadState[]) =>
      items.filter((i) => states.includes(i.state)).length;
    return {
      pending: count('queued', 'hashing', 'uploading', 'completing'),
      done: count('done'),
      duplicate: count('duplicate'),
      failed: count('failed'),
    };
  });
  /** Bumped whenever an upload completes, so the library can refresh. */
  readonly completed = signal(0);

  constructor() {
    effect(() => {
      if (!this.auth.user()) {
        untracked(() => {
          if (this.items().length) {
            this.items().forEach((i) => this.cancel(i.id));
            this.items.set([]);
          }
        });
      }
    });
    // Leaving or reloading the page stops uploads in progress: ask first.
    window.addEventListener('beforeunload', (event) => {
      if (this.active()) {
        event.preventDefault();
      }
    });
  }

  /** Queues files; ones with an unsupported extension are listed as failed straight away. */
  add(files: Iterable<File>): void {
    const added: UploadItem[] = [];
    for (const file of files) {
      const supported = isAcceptedFile(file.name);
      added.push({
        id: this.nextId++,
        file,
        state: supported ? 'queued' : 'failed',
        progress: 0,
        message: supported
          ? null
          : 'Not a supported photo or video type (JPEG, PNG, GIF, WebP, HEIC, TIFF, MP4, MOV, …)',
        mediaId: null,
      });
    }
    this.items.update((items) => [...items, ...added]);
    void this.run();
  }

  /**
   * Admin: uploads files a browser scan found to belong to the scan's owner. Already-queued items of the same scan
   * are not added twice.
   */
  addScanImports(entries: { file: File; scanImport: ScanImport }[]): number {
    const queued = new Set(
      this.items()
        .filter(
          (i) => i.scanImport && ['queued', 'hashing', 'uploading', 'completing'].includes(i.state),
        )
        .map((i) => `${i.scanImport!.scanId}/${i.scanImport!.itemId}`),
    );
    const added: UploadItem[] = entries
      .filter((e) => !queued.has(`${e.scanImport.scanId}/${e.scanImport.itemId}`))
      .map((e) => ({
        id: this.nextId++,
        file: e.file,
        state: 'queued' as const,
        progress: 0,
        message: null,
        mediaId: null,
        scanImport: e.scanImport,
      }));
    this.items.update((items) => [...items, ...added]);
    void this.run();
    return added.length;
  }

  retry(id: number): void {
    this.patch(id, { state: 'queued', progress: 0, message: null, mediaId: null });
    void this.run();
  }

  cancel(id: number): void {
    const item = this.items().find((i) => i.id === id);
    if (!item || !['queued', 'hashing', 'uploading'].includes(item.state)) {
      return;
    }
    this.cancel$.get(id)?.next();
    this.patch(id, { state: 'cancelled', message: null });
  }

  /** Removes finished, duplicate, failed and cancelled entries. */
  clearFinished(): void {
    this.items.update((items) =>
      items.filter((i) => ['queued', 'hashing', 'uploading', 'completing'].includes(i.state)),
    );
  }

  private async run(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      for (let next = this.firstQueued(); next; next = this.firstQueued()) {
        await this.process(next);
      }
    } finally {
      this.running = false;
    }
  }

  private firstQueued(): UploadItem | undefined {
    return this.items().find((i) => i.state === 'queued');
  }

  private async process(item: UploadItem): Promise<void> {
    const cancel$ = new Subject<void>();
    this.cancel$.set(item.id, cancel$);
    const cancelled = () => this.items().find((i) => i.id === item.id)?.state === 'cancelled';
    let started: UploadStart | null = null;
    try {
      const scanImport = item.scanImport;
      if (scanImport) {
        // The scan already hashed it; the server checks the hash again after the upload.
        started = await firstValueFrom(
          this.scans.uploadItem(scanImport.scanId, scanImport.itemId).pipe(takeUntil(cancel$)),
        );
      } else {
        this.patch(item.id, { state: 'hashing', progress: 0 });
        const sha256 = await sha256File(
          item.file,
          (p) => this.patch(item.id, { progress: p }),
          cancelled,
        );
        started = await firstValueFrom(
          this.uploads
            .startUpload({
              filename: item.file.name,
              size: item.file.size,
              mimeType: item.file.type,
              sha256,
              lastModified: item.file.lastModified
                ? new Date(item.file.lastModified).toISOString()
                : null,
            })
            .pipe(takeUntil(cancel$)),
        );
      }
      this.patch(item.id, { state: 'uploading', progress: 0, mediaId: started.mediaId });
      const parts = await this.sendParts(item, started, cancel$);

      this.patch(item.id, { state: 'completing', progress: 1 });
      await firstValueFrom(this.uploads.completeUpload(started.mediaId, { parts }));
      this.patch(item.id, { state: 'done' });
      this.completed.update((n) => n + 1);
    } catch (err) {
      if (cancelled()) {
        this.abandon(started);
        return;
      }
      if (err instanceof HttpErrorResponse && err.status === 409 && isApiError(err.error)) {
        this.patch(item.id, {
          state: 'duplicate',
          message: /trash/.test(err.error.message ?? '')
            ? 'In the trash: restore it there'
            : 'Already in the library',
          mediaId: err.error.existingMediaId ?? null,
        });
        return;
      }
      this.abandon(started);
      this.patch(item.id, {
        state: 'failed',
        message:
          err instanceof HttpErrorResponse
            ? apiErrorMessage(err, 'Upload failed.')
            : err instanceof Error
              ? err.message
              : 'Upload failed.',
      });
    } finally {
      this.cancel$.delete(item.id);
    }
  }

  /** Sends every part, {@link PARALLEL_PARTS} at a time, retrying each a few times. */
  private async sendParts(
    item: UploadItem,
    start: UploadStart,
    cancel$: Subject<void>,
  ): Promise<{ partNumber: number; etag: string }[]> {
    const loaded = new Map<number, number>();
    const results: { partNumber: number; etag: string }[] = [];
    const pending = [...start.parts];
    const report = () => {
      const sent = [...loaded.values()].reduce((a, b) => a + b, 0);
      this.patch(item.id, { progress: Math.min(1, sent / Math.max(1, item.file.size)) });
    };

    const worker = async () => {
      for (let part = pending.shift(); part; part = pending.shift()) {
        const from = (part.partNumber - 1) * start.partSize;
        const chunk = item.file.slice(from, Math.min(item.file.size, from + start.partSize));
        for (let attempt = 1; ; attempt++) {
          try {
            const done = await firstValueFrom(
              this.uploads.putPart(part.url, chunk).pipe(
                // Unsubscribing on a stall aborts the request.
                timeout({
                  each: PART_STALL_MS,
                  with: () => throwError(() => new PartStalledError()),
                }),
                takeUntil(cancel$),
                tap((e) => {
                  if (e.kind === 'progress') {
                    loaded.set(part!.partNumber, e.loaded);
                    report();
                  }
                }),
                last(),
              ),
            );
            if (done.kind === 'done') {
              loaded.set(part.partNumber, chunk.size);
              report();
              results.push({ partNumber: part.partNumber, etag: done.etag });
            }
            break;
          } catch (err) {
            loaded.set(part.partNumber, 0);
            if (
              attempt >= PART_ATTEMPTS ||
              this.items().find((i) => i.id === item.id)?.state === 'cancelled'
            ) {
              throw err instanceof HttpErrorResponse
                ? new Error(
                    err.status === 0
                      ? "Couldn't reach the storage service. Check your connection and retry."
                      : `The storage service rejected the upload (HTTP ${err.status}).`,
                  )
                : err;
            }
            await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_PARTS, start.parts.length) }, worker));
    return results.sort((a, b) => a.partNumber - b.partNumber);
  }

  /** Best effort: tells the server to drop an unfinished upload (it also expires after a day). */
  private abandon(started: UploadStart | null): void {
    if (started) {
      this.uploads.abortUpload(started.mediaId).subscribe({ error: () => {} });
    }
  }

  private patch(id: number, changes: Partial<UploadItem>): void {
    this.items.update((items) => items.map((i) => (i.id === id ? { ...i, ...changes } : i)));
  }
}
