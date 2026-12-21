import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ACCEPTED_EXTENSIONS } from '../../models/upload.model';
import { UploadItem, UploadQueueService, UploadState } from '../../services/upload-queue.service';
import { formatBytes } from '../../shared/format';

const LABELS: Record<UploadState, string> = {
  queued: 'Waiting',
  hashing: 'Checking',
  uploading: 'Uploading',
  completing: 'Finishing',
  done: 'Uploaded',
  duplicate: 'Already in the library',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/**
 * Pick or drop photos to upload. Each file is fingerprinted first (duplicates are skipped without sending them),
 * then sent straight to storage in parts. Uploads continue while you browse; leaving the site stops them.
 */
@Component({
  selector: 'app-upload',
  imports: [RouterLink],
  templateUrl: './upload.component.html',
  styleUrl: './upload.component.css',
})
export class UploadComponent {
  protected readonly queue = inject(UploadQueueService);

  readonly accept = [...ACCEPTED_EXTENSIONS, 'image/*', 'video/*'].join(',');
  readonly formatBytes = formatBytes;
  readonly dragging = signal(false);
  readonly items = computed(() => [...this.queue.items()].reverse());
  readonly hasFinished = computed(() =>
    this.queue.items().some((i) => ['done', 'duplicate', 'failed', 'cancelled'].includes(i.state)),
  );

  label(item: UploadItem): string {
    return LABELS[item.state];
  }

  picked(input: HTMLInputElement): void {
    if (input.files?.length) {
      this.queue.add(Array.from(input.files));
    }
    input.value = ''; // picking the same files again must fire change again
  }

  dragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  dropped(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length) {
      this.queue.add(files);
    }
  }

  percent(item: UploadItem): number {
    return Math.round(item.progress * 100);
  }

  inProgress(item: UploadItem): boolean {
    return ['hashing', 'uploading', 'completing'].includes(item.state);
  }
}
