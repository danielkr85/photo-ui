import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TitleCasePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import { ImportFolder, Scan, ScanRequest, ScanSource } from '../../models/scan.model';
import { User } from '../../models/user.model';
import { AuthService } from '../../services/auth.service';
import { BrowserScanService, PickedFile, pickedFolder } from '../../services/browser-scan.service';
import { AdminScanService } from '../../services/scan.service';
import { AdminUserService } from '../../services/user.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { formatBytes, formatDateTime } from '../../shared/format';

/**
 * Admin backfill scans: the list of scans and the form to start one. A scan compares a folder (on the server or
 * this computer) or an S3 prefix with the library to find new files and copies.
 */
@Component({
  selector: 'app-admin-scans',
  imports: [ReactiveFormsModule, RouterLink, TitleCasePipe],
  templateUrl: './admin-scans.component.html',
  styleUrl: './admin-scans.component.css',
})
export class AdminScansComponent implements OnInit {
  private readonly scanService = inject(AdminScanService);
  private readonly userService = inject(AdminUserService);
  private readonly browserScans = inject(BrowserScanService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly serverError = serverError;
  readonly formatBytes = formatBytes;
  readonly formatDateTime = formatDateTime;

  readonly scans = signal<Scan[]>([]);
  readonly users = signal<User[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly starting = signal(false);
  readonly formError = signal<string | null>(null);
  /** Server folder browser (LOCAL scans). */
  readonly folder = signal<ImportFolder | null>(null);
  readonly folderError = signal<string | null>(null);
  /** The folder picked on this computer (BROWSER scans). */
  readonly picked = signal<{ name: string; files: PickedFile[] } | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    source: ['LOCAL' as ScanSource],
    targetOwnerId: [0, [Validators.min(1)]],
    bucket: ['', [Validators.maxLength(255)]],
    prefix: ['', [Validators.maxLength(1024)]],
  });
  readonly source = toSignal(this.form.controls.source.valueChanges, {
    initialValue: this.form.controls.source.value,
  });
  readonly browserBusy = computed(() => this.browserScans.progress()?.state === 'hashing');

  ngOnInit(): void {
    forkJoin([this.scanService.getScans(), this.userService.getUsers()]).subscribe({
      next: ([scans, users]) => {
        this.scans.set(scans);
        this.users.set(users.filter((u) => u.enabled));
        const me = this.auth.user()?.id ?? 0;
        this.form.controls.targetOwnerId.setValue(me);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load scans.'));
        this.loading.set(false);
      },
    });
    this.openFolder('');
  }

  openFolder(path: string): void {
    this.folderError.set(null);
    this.scanService.getFolders(path).subscribe({
      next: (folder) => this.folder.set(folder),
      error: (err) =>
        this.folderError.set(apiErrorMessage(err, "Couldn't list the server's folders.")),
    });
  }

  /** "a/b" → [{name:'a',path:'a'},{name:'b',path:'a/b'}] for the breadcrumb. */
  crumbs(path: string): { name: string; path: string }[] {
    const parts = path ? path.split('/') : [];
    return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join('/') }));
  }

  join(parent: string, child: string): string {
    return parent ? `${parent}/${child}` : child;
  }

  pickFolder(input: HTMLInputElement): void {
    if (input.files?.length) {
      this.picked.set(pickedFolder(input.files));
    }
    input.value = '';
  }

  start(): void {
    const v = this.form.getRawValue();
    if (v.targetOwnerId < 1) {
      this.formError.set('Choose who the imported files will belong to.');
      return;
    }
    const request: ScanRequest = { source: v.source, targetOwnerId: v.targetOwnerId };
    if (v.source === 'LOCAL') {
      request.root = this.folder()?.path ?? '';
    } else if (v.source === 'S3') {
      if (!v.bucket.trim()) {
        this.formError.set('Enter the bucket to scan.');
        return;
      }
      request.bucket = v.bucket.trim();
      request.prefix = v.prefix.trim();
    } else {
      const picked = this.picked();
      if (!picked?.files.length) {
        this.formError.set('Choose a folder with files in it.');
        return;
      }
      if (this.browserBusy()) {
        this.formError.set('Another folder is still being scanned in this tab.');
        return;
      }
      request.root = picked.name || 'Folder on this computer';
    }
    this.starting.set(true);
    this.formError.set(null);
    this.scanService.startScan(request).subscribe({
      next: (scan) => {
        this.starting.set(false);
        if (scan.source === 'BROWSER') {
          void this.browserScans.run(scan.id, this.picked()!.files);
          this.picked.set(null);
        }
        void this.router.navigate(['/admin/scans', scan.id]);
      },
      error: (err) => {
        this.starting.set(false);
        this.formError.set(applyServerErrors(this.form, err, 'The scan could not be started.'));
      },
    });
  }

  ownerName(id: number): string {
    return this.users().find((u) => u.id === id)?.displayName ?? '';
  }

  progressText(scan: Scan): string {
    if (scan.status === 'RUNNING') {
      const files = scan.filesFound
        ? `${scan.filesProcessed} of ${scan.filesFound} files`
        : `${scan.filesProcessed} files so far`;
      const r = scan.reading;
      return r?.size
        ? `${files}, reading one (${Math.min(100, Math.round((100 * r.bytesRead) / r.size))}%)`
        : files;
    }
    return `${scan.filesProcessed} files`;
  }
}
