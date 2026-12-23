import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import { Job, JobAttempt, JobDetail, JobPage, JobStats, JobStatus } from '../../models/job.model';
import { AdminJobService } from '../../services/job.service';
import { formatBytes, formatDateTime } from '../../shared/format';

/** What each processing stage is called on screen. */
const STAGE_LABELS: Record<string, string> = {
  copy: 'Copy in',
  download: 'Download',
  verify: 'Check',
  metadata: 'Read details',
  raw_preview: 'RAW preview',
  probe: 'Read video',
  poster: 'Video frame',
  resize: 'Resize',
  transcode: 'Convert video',
  upload: 'Upload',
  save: 'Save',
};

/** Admin overview of background processing: progress, what failed and why, what is waiting, and retrying. */
@Component({
  selector: 'app-admin-jobs',
  imports: [RouterLink],
  templateUrl: './admin-jobs.component.html',
  styleUrl: './admin-jobs.component.css',
})
export class AdminJobsComponent implements OnInit {
  private readonly jobService = inject(AdminJobService);
  private readonly destroyRef = inject(DestroyRef);

  readonly tabs: { status: JobStatus; label: string }[] = [
    { status: 'FAILED', label: 'Failed' },
    { status: 'PENDING', label: 'Waiting' },
    { status: 'RUNNING', label: 'Running' },
    { status: 'DONE', label: 'Done' },
  ];
  readonly status = signal<JobStatus>('FAILED');
  readonly page = signal<JobPage | null>(null);
  readonly stats = signal<JobStats | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  /** The job whose details are open, and those details once loaded. */
  readonly openId = signal<number | null>(null);
  readonly detail = signal<JobDetail | null>(null);
  readonly detailError = signal<string | null>(null);
  readonly formatDateTime = formatDateTime;
  readonly formatBytes = formatBytes;

  private request: Subscription | null = null;
  private detailRequest: Subscription | null = null;

  ngOnInit(): void {
    this.load();
    this.destroyRef.onDestroy(() => {
      this.request?.unsubscribe();
      this.detailRequest?.unsubscribe();
    });
  }

  show(status: JobStatus): void {
    this.status.set(status);
    this.page.set(null);
    this.message.set(null);
    this.close();
    this.load();
  }

  load(page = 0): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.jobService.getJobs(this.status(), page).subscribe({
      next: (result) => {
        this.page.set(result);
        this.error.set(null);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load the jobs.'));
        this.loading.set(false);
      },
    });
    this.jobService.getStats().subscribe({
      next: (stats) => this.stats.set(stats),
      error: () => this.stats.set(null),
    });
  }

  /** Opens a job's details, or closes them if they are open. */
  toggle(job: Job): void {
    if (this.openId() === job.id) {
      this.close();
      return;
    }
    this.openId.set(job.id);
    this.detail.set(null);
    this.detailError.set(null);
    this.detailRequest?.unsubscribe();
    this.detailRequest = this.jobService.getJob(job.id).subscribe({
      next: (detail) => this.detail.set(detail),
      error: (err) => this.detailError.set(apiErrorMessage(err, 'Failed to load the details.')),
    });
  }

  retry(job: Job): void {
    this.busy.set(true);
    this.jobService.retry(job.id).subscribe({
      next: () => this.queued(`${job.originalFilename} is queued again.`),
      error: (err) => this.failed(err),
    });
  }

  retryAll(): void {
    this.busy.set(true);
    this.jobService.retryAll().subscribe({
      next: ({ updated }) =>
        this.queued(`${updated} ${updated === 1 ? 'job is' : 'jobs are'} queued again.`),
      error: (err) => this.failed(err),
    });
  }

  stageLabel(stage: string | null): string {
    return stage ? (STAGE_LABELS[stage] ?? stage) : 'start';
  }

  /** "Download 1.2 s · Resize 3.4 s". */
  timings(timings: Record<string, number>): string {
    return Object.entries(timings)
      .map(([stage, ms]) => `${this.stageLabel(stage)} ${this.seconds(ms)}`)
      .join(' · ');
  }

  /** Stage shares of the total, for the stacked bar. */
  shares(timings: Record<string, number>): { stage: string; label: string; percent: number }[] {
    const total = Object.values(timings).reduce((sum, ms) => sum + ms, 0);
    if (total === 0) {
      return [];
    }
    return Object.entries(timings)
      .filter(([, ms]) => ms > 0)
      .map(([stage, ms]) => ({
        stage,
        label: `${this.stageLabel(stage)} ${this.seconds(ms)}`,
        percent: (ms / total) * 100,
      }));
  }

  seconds(ms: number): string {
    return ms < 60_000
      ? `${(ms / 1000).toFixed(1)} s`
      : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
  }

  eta(minutes: number): string {
    if (minutes < 1) {
      return 'under a minute';
    }
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h > 0 ? `about ${h} h ${m} min` : `about ${m} min`;
  }

  outcome(attempt: JobAttempt): string {
    switch (attempt.outcome) {
      case 'DONE':
        return 'Done';
      case 'RETRY':
        return `Failed at ${this.stageLabel(attempt.stage).toLowerCase()}, tried again later`;
      default:
        return `Failed at ${this.stageLabel(attempt.stage).toLowerCase()}`;
    }
  }

  private close(): void {
    this.detailRequest?.unsubscribe();
    this.openId.set(null);
    this.detail.set(null);
    this.detailError.set(null);
  }

  private queued(message: string): void {
    this.busy.set(false);
    this.message.set(message);
    this.close();
    this.load();
  }

  private failed(err: unknown): void {
    this.busy.set(false);
    this.error.set(apiErrorMessage(err, 'Failed to queue the job again.'));
  }
}
