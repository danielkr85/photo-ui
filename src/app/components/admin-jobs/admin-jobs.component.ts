import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import { Job, JobPage, JobStatus } from '../../models/job.model';
import { AdminJobService } from '../../services/job.service';
import { formatDateTime } from '../../shared/format';

/** Admin overview of background processing: what failed and why, what is waiting, and retrying. */
@Component({
  selector: 'app-admin-jobs',
  templateUrl: './admin-jobs.component.html',
})
export class AdminJobsComponent implements OnInit {
  private readonly jobService = inject(AdminJobService);
  private readonly destroyRef = inject(DestroyRef);

  readonly tabs: { status: JobStatus; label: string }[] = [
    { status: 'FAILED', label: 'Failed' },
    { status: 'PENDING', label: 'Waiting' },
    { status: 'RUNNING', label: 'Running' },
  ];
  readonly status = signal<JobStatus>('FAILED');
  readonly page = signal<JobPage | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly formatDateTime = formatDateTime;

  private request: Subscription | null = null;

  ngOnInit(): void {
    this.load();
    this.destroyRef.onDestroy(() => this.request?.unsubscribe());
  }

  show(status: JobStatus): void {
    this.status.set(status);
    this.page.set(null);
    this.message.set(null);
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

  private queued(message: string): void {
    this.busy.set(false);
    this.message.set(message);
    this.load();
  }

  private failed(err: unknown): void {
    this.busy.set(false);
    this.error.set(apiErrorMessage(err, 'Failed to queue the job again.'));
  }
}
