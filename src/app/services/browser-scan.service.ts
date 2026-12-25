import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '../models/api-error.model';
import {
  ScanItemInput,
  ScanSidecarInput,
  SIDECAR_BATCH_SIZE,
  SIDECAR_MAX_LENGTH,
} from '../models/scan.model';
import { isAcceptedFile } from '../models/upload.model';
import { sha256File } from '../shared/hash';
import { AuthService } from './auth.service';
import { AdminScanService } from './scan.service';

export type BrowserScanState = 'hashing' | 'done' | 'failed' | 'cancelled';

export interface BrowserScanProgress {
  scanId: number;
  state: BrowserScanState;
  /** Files to look at (hidden files and NAS thumbnail folders excluded). */
  total: number;
  /** Files read (or skipped as unsupported) so far. */
  done: number;
  error: string | null;
}

/** Files per request: small enough to show steady progress, far below the API's limit of 1000. */
const BATCH = 200;

/** A picked file and its path below the picked folder. */
export interface PickedFile {
  path: string;
  file: File;
}

/**
 * Admin browser scans: hashes the files of a folder picked on this computer and sends them to the scan in batches,
 * after the JSON files a Google Takeout keeps beside its photos.
 * Root-provided so a scan keeps going while the admin looks at other pages. The picked files stay in memory for
 * this tab so NEW ones can be uploaded afterwards; after a reload the folder must be picked again. Cleared on
 * sign-out.
 */
@Injectable({ providedIn: 'root' })
export class BrowserScanService {
  private readonly scans = inject(AdminScanService);
  private readonly auth = inject(AuthService);

  private readonly files = new Map<number, Map<string, File>>();
  private cancelled = false;

  /** The scan running in this tab, or the last one that ran. */
  readonly progress = signal<BrowserScanProgress | null>(null);

  constructor() {
    effect(() => {
      if (!this.auth.user()) {
        untracked(() => {
          this.cancelled = true;
          this.files.clear();
          this.progress.set(null);
        });
      }
    });
  }

  /** Whether a scan is hashing in this tab now. */
  running(): boolean {
    return this.progress()?.state === 'hashing';
  }

  /** The picked folder's files for a scan, keyed by path; undefined if not picked in this tab. */
  filesFor(scanId: number): ReadonlyMap<string, File> | undefined {
    return this.files.get(scanId);
  }

  /** Keeps a re-picked folder's files for importing (after a reload). */
  attach(scanId: number, picked: PickedFile[]): void {
    this.files.set(scanId, new Map(picked.map((p) => [p.path, p.file])));
  }

  /** Hashes every file and sends them to the scan, then marks it finished. */
  async run(scanId: number, picked: PickedFile[]): Promise<void> {
    this.cancelled = false;
    this.attach(scanId, picked);
    this.progress.set({ scanId, state: 'hashing', total: picked.length, done: 0, error: null });
    let batch: ScanItemInput[] = [];
    try {
      const sidecars = await this.sendSidecars(scanId, picked);
      for (const { path, file } of picked) {
        if (this.cancelled) {
          return;
        }
        if (sidecars.has(path)) {
          continue;
        }
        batch.push(await this.describe(path, file));
        this.progress.update((p) => (p ? { ...p, done: p.done + 1 } : p));
        if (batch.length >= BATCH) {
          await firstValueFrom(this.scans.addItems(scanId, batch));
          batch = [];
        }
      }
      if (this.cancelled) {
        return;
      }
      if (batch.length) {
        await firstValueFrom(this.scans.addItems(scanId, batch));
      }
      await firstValueFrom(this.scans.finishScan(scanId));
      this.progress.update((p) => (p ? { ...p, state: 'done' } : p));
    } catch (err) {
      if (this.cancelled) {
        return;
      }
      this.progress.update((p) =>
        p
          ? {
              ...p,
              state: 'failed',
              error:
                err instanceof HttpErrorResponse
                  ? apiErrorMessage(err, 'Sending the files failed.')
                  : 'Reading the files failed.',
            }
          : p,
      );
      // The scan can't continue from here: stop it on the server so it doesn't stay "running".
      this.scans.cancelScan(scanId).subscribe({ error: () => {} });
    }
  }

  /** Stops hashing; the server-side scan is cancelled by the caller. */
  cancel(): void {
    this.cancelled = true;
    this.progress.update((p) => (p && p.state === 'hashing' ? { ...p, state: 'cancelled' } : p));
  }

  /** The JSON files that describe photos of a Google Takeout; the server knows which those are. */
  private async sendSidecars(scanId: number, picked: PickedFile[]): Promise<Set<string>> {
    const json = picked.filter(
      ({ path, file }) => /\.json$/i.test(path) && file.size <= SIDECAR_MAX_LENGTH,
    );
    const accepted = new Set<string>();
    for (let i = 0; i < json.length && !this.cancelled; i += SIDECAR_BATCH_SIZE) {
      const files = await Promise.all(
        json.slice(i, i + SIDECAR_BATCH_SIZE).map(async ({ path, file }) => ({
          path,
          content: await file.text().catch(() => null), // listed as an item, like other files
        })),
      );
      const readable = files.filter((f): f is ScanSidecarInput => f.content !== null);
      if (readable.length && !this.cancelled) {
        const answer = await firstValueFrom(this.scans.addSidecars(scanId, readable));
        answer.accepted.forEach((path) => accepted.add(path));
        this.progress.update((p) => (p ? { ...p, done: accepted.size } : p));
      }
    }
    return accepted;
  }

  private async describe(path: string, file: File): Promise<ScanItemInput> {
    const item: ScanItemInput = {
      path,
      size: file.size,
      lastModified: file.lastModified ? new Date(file.lastModified).toISOString() : null,
    };
    if (!isAcceptedFile(path)) {
      return item; // the server lists it as unsupported; no need to read it
    }
    try {
      return {
        ...item,
        sha256: await sha256File(
          file,
          () => {},
          () => this.cancelled,
        ),
      };
    } catch (err) {
      if (this.cancelled) {
        throw err;
      }
      return { ...item, error: "Couldn't read the file" };
    }
  }
}

/**
 * The files of a folder picked with `<input webkitdirectory>`, with paths below the picked folder, leaving out
 * hidden files and folders and NAS thumbnail folders (as the server's own scans do). Also returns the folder's name.
 */
export function pickedFolder(files: FileList | File[]): { name: string; files: PickedFile[] } {
  let name = '';
  const picked: PickedFile[] = [];
  for (const file of Array.from(files)) {
    const parts = (file.webkitRelativePath || file.name).split('/');
    if (parts.length > 1) {
      name ||= parts[0];
      parts.shift();
    }
    const hidden = parts.some(
      (p) => p.startsWith('.') || p === '@eaDir' || p === '$RECYCLE.BIN' || p === 'Thumbs.db',
    );
    if (!hidden) {
      picked.push({ path: parts.join('/'), file });
    }
  }
  picked.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { name, files: picked };
}
