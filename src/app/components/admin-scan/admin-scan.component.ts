import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { TitleCasePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  CLASSIFICATION_LABELS,
  DATE_SOURCE_LABELS,
  Scan,
  SCAN_CLASSIFICATIONS,
  ScanClassification,
  ScanItem,
} from '../../models/scan.model';
import { BrowserScanService, pickedFolder } from '../../services/browser-scan.service';
import { AdminScanService } from '../../services/scan.service';
import { UploadQueueService } from '../../services/upload-queue.service';
import { formatBytes, formatDateTime } from '../../shared/format';

const PAGE_SIZE = 100;
/** How often a running scan or its imports are refreshed. */
const POLL_MS = 2000;

/**
 * One scan: progress while it runs, then the report by classification. NEW items can be imported (server-side
 * copies for server and S3 scans, uploads from this browser for browser scans); IN_LIBRARY and DUPLICATE_IN_SCAN
 * items are candidates for deletion at the source, which the admin does outside the app.
 */
@Component({
  selector: 'app-admin-scan',
  imports: [RouterLink, TitleCasePipe],
  templateUrl: './admin-scan.component.html',
})
export class AdminScanComponent implements OnInit {
  private readonly scanService = inject(AdminScanService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly browserScans = inject(BrowserScanService);
  private readonly uploadQueue = inject(UploadQueueService);

  readonly formatBytes = formatBytes;
  readonly formatDateTime = formatDateTime;
  /** One tab each; Google's trash only when there is something in it. */
  readonly classifications = computed(() =>
    SCAN_CLASSIFICATIONS.filter((c) => c !== 'TRASHED' || this.scan()?.classifications.TRASHED),
  );
  readonly labels = CLASSIFICATION_LABELS;
  readonly dateSources = DATE_SOURCE_LABELS;

  readonly id = Number(this.route.snapshot.paramMap.get('id'));
  readonly scan = signal<Scan | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly message = signal<{ kind: 'success' | 'danger' | 'info'; text: string } | null>(null);

  readonly tab = signal<ScanClassification | null>(null);
  readonly items = signal<ScanItem[]>([]);
  readonly page = signal(0);
  readonly totalPages = signal(0);
  readonly totalItems = signal(0);
  readonly itemsLoading = signal(false);
  readonly selected = signal<ReadonlySet<number>>(new Set());
  readonly busy = signal(false);

  /** This tab's browser-scan progress, if it is for this scan. */
  readonly hashing = computed(() => {
    const p = this.browserScans.progress();
    return p && p.scanId === this.id ? p : null;
  });
  readonly running = computed(() => this.scan()?.status === 'RUNNING');
  readonly percent = computed(() => {
    const s = this.scan();
    const h = this.hashing();
    if (h && h.state === 'hashing') {
      return h.total ? Math.round((100 * h.done) / h.total) : 0;
    }
    if (!s || !s.filesFound) {
      return 0;
    }
    // Count the part of the file being read, so one large file still moves the bar.
    const partial = s.reading?.size ? s.reading.bytesRead / s.reading.size : 0;
    return Math.min(100, Math.round((100 * (s.filesProcessed + partial)) / s.filesFound));
  });
  /** The file being read, how far (percent) and how fast (bytes per second, from the last two polls). */
  readonly reading = computed(() => {
    const r = this.scan()?.reading;
    if (!r) {
      return null;
    }
    const name = r.path.split('/').pop() || r.path;
    return {
      name,
      path: r.path,
      bytesRead: r.bytesRead,
      size: r.size,
      percent: r.size ? Math.min(100, Math.round((100 * r.bytesRead) / r.size)) : 0,
      rate: this.readRate(),
    };
  });
  private readonly readRate = signal<number | null>(null);
  private readSample: { path: string; bytes: number; at: number } | null = null;
  /** NEW items on this page that can still be imported. */
  readonly importable = computed(() =>
    this.items().filter(
      (i) =>
        i.classification === 'NEW' && (i.importStatus === 'NONE' || i.importStatus === 'FAILED'),
    ),
  );
  /** Browser scans: whether this tab still has the picked files. */
  readonly haveFiles = signal(false);

  ngOnInit(): void {
    this.haveFiles.set(!!this.browserScans.filesFor(this.id));
    this.load(true);
    interval(POLL_MS)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const s = this.scan();
        if (s && (s.status === 'RUNNING' || s.imports.queued > 0)) {
          this.load(false);
        }
      });
  }

  showTab(tab: ScanClassification | null): void {
    this.tab.set(tab);
    this.page.set(0);
    this.selected.set(new Set());
    this.loadItems();
  }

  goToPage(page: number): void {
    this.page.set(page);
    this.selected.set(new Set());
    this.loadItems();
  }

  toggle(item: ScanItem, checked: boolean): void {
    this.selected.update((s) => {
      const next = new Set(s);
      if (checked) {
        next.add(item.id);
      } else {
        next.delete(item.id);
      }
      return next;
    });
  }

  toggleAll(checked: boolean): void {
    this.selected.set(checked ? new Set(this.importable().map((i) => i.id)) : new Set());
  }

  /** Server and S3 scans: the server copies the files in. */
  importSelected(all: boolean): void {
    const request = all ? { all: true } : { itemIds: [...this.selected()] };
    this.busy.set(true);
    this.scanService.importItems(this.id, request).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.selected.set(new Set());
        this.message.set({
          kind: 'success',
          text:
            `${result.queued} ${result.queued === 1 ? 'file' : 'files'} queued for import` +
            (result.skipped ? `; ${result.skipped} skipped (not new, or already imported)` : '') +
            '.',
        });
        this.load(false);
      },
      error: (err) => {
        this.busy.set(false);
        this.message.set({
          kind: 'danger',
          text: apiErrorMessage(err, 'The import could not start.'),
        });
      },
    });
  }

  /** Browser scans: uploads the selected (or all importable) NEW files from this tab, for the scan's owner. */
  async uploadSelected(all: boolean): Promise<void> {
    const files = this.browserScans.filesFor(this.id);
    if (!files) {
      return;
    }
    this.busy.set(true);
    try {
      const targets = all
        ? await this.allImportable()
        : this.importable().filter((i) => this.selected().has(i.id));
      const missing: string[] = [];
      const entries = targets.flatMap((item) => {
        const file = files.get(item.path);
        if (!file || file.size !== item.sizeBytes || !item.sha256) {
          missing.push(item.path);
          return [];
        }
        return [{ file, scanImport: { scanId: this.id, itemId: item.id, sha256: item.sha256 } }];
      });
      const added = this.uploadQueue.addScanImports(entries);
      this.selected.set(new Set());
      this.message.set({
        kind: missing.length ? 'info' : 'success',
        text:
          `${added} ${added === 1 ? 'file' : 'files'} added to the upload queue.` +
          (missing.length
            ? ` ${missing.length} changed or missing in the chosen folder and were left out.`
            : ''),
      });
    } catch (err) {
      this.message.set({
        kind: 'danger',
        text: apiErrorMessage(err, 'Loading the new files failed.'),
      });
    } finally {
      this.busy.set(false);
    }
  }

  /** After a reload: pick the same folder again so its new files can be uploaded. */
  repick(input: HTMLInputElement): void {
    if (input.files?.length) {
      this.browserScans.attach(this.id, pickedFolder(input.files).files);
      this.haveFiles.set(true);
    }
    input.value = '';
  }

  cancel(): void {
    this.busy.set(true);
    if (this.hashing()?.state === 'hashing') {
      this.browserScans.cancel();
    }
    this.scanService.cancelScan(this.id).subscribe({
      next: (scan) => {
        this.busy.set(false);
        this.scan.set(scan);
        this.loadItems();
      },
      error: (err) => {
        this.busy.set(false);
        this.message.set({
          kind: 'danger',
          text: apiErrorMessage(err, 'The scan could not be cancelled.'),
        });
      },
    });
  }

  delete(): void {
    this.busy.set(true);
    this.scanService.deleteScan(this.id).subscribe({
      next: () => void this.router.navigate(['/admin/scans']),
      error: (err) => {
        this.busy.set(false);
        this.message.set({
          kind: 'danger',
          text: apiErrorMessage(err, 'The scan could not be deleted.'),
        });
      },
    });
  }

  downloadCsv(): void {
    const tab = this.tab();
    this.scanService.downloadCsv(this.id, tab).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `scan-${this.id}${tab ? '-' + tab.toLowerCase() : ''}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (err) =>
        this.message.set({
          kind: 'danger',
          text: apiErrorMessage(err, 'The report could not be downloaded.'),
        }),
    });
  }

  importLabel(item: ScanItem): string | null {
    switch (item.importStatus) {
      case 'QUEUED':
        return 'Importing';
      case 'IMPORTED':
        return 'Imported';
      case 'FAILED':
        return 'Import failed';
      default:
        return null;
    }
  }

  private load(withItems: boolean): void {
    this.scanService.getScan(this.id).subscribe({
      next: (scan) => {
        const before = this.scan();
        this.sampleReadRate(scan);
        this.scan.set(scan);
        this.loading.set(false);
        // Refresh the list while results arrive or imports progress, and once when the scan ends.
        const changed =
          !before ||
          before.filesProcessed !== scan.filesProcessed ||
          before.status !== scan.status ||
          before.imports.queued !== scan.imports.queued ||
          before.imports.imported !== scan.imports.imported;
        if (withItems || changed) {
          this.loadItems();
        }
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load the scan.'));
        this.loading.set(false);
      },
    });
  }

  private sampleReadRate(scan: Scan): void {
    const r = scan.reading;
    const now = Date.now();
    if (!r) {
      this.readSample = null;
      this.readRate.set(null);
      return;
    }
    const last = this.readSample;
    if (last && last.path === r.path && now > last.at && r.bytesRead >= last.bytes) {
      this.readRate.set(((r.bytesRead - last.bytes) * 1000) / (now - last.at));
    } else if (!last || last.path !== r.path) {
      this.readRate.set(null);
    }
    this.readSample = { path: r.path, bytes: r.bytesRead, at: now };
  }

  private loadItems(): void {
    this.itemsLoading.set(true);
    this.scanService.getItems(this.id, this.tab(), this.page(), PAGE_SIZE).subscribe({
      next: (page) => {
        this.items.set(page.items);
        this.totalPages.set(page.totalPages);
        this.totalItems.set(page.totalItems);
        this.itemsLoading.set(false);
        const ids = new Set(page.items.map((i) => i.id));
        this.selected.update((s) => new Set([...s].filter((id) => ids.has(id))));
      },
      error: (err) => {
        this.itemsLoading.set(false);
        this.message.set({
          kind: 'danger',
          text: apiErrorMessage(err, 'Failed to load the files.'),
        });
      },
    });
  }

  /** Every importable NEW item of the scan, across pages. */
  private async allImportable(): Promise<ScanItem[]> {
    const result: ScanItem[] = [];
    for (let page = 0; ; page++) {
      const p = await new Promise<{ items: ScanItem[]; totalPages: number }>((resolve, reject) =>
        this.scanService
          .getItems(this.id, 'NEW', page, 500)
          .subscribe({ next: resolve, error: reject }),
      );
      result.push(
        ...p.items.filter((i) => i.importStatus === 'NONE' || i.importStatus === 'FAILED'),
      );
      if (page + 1 >= p.totalPages) {
        return result;
      }
    }
  }
}
