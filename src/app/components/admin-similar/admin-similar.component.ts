import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../models/api-error.model';
import { SimilarPhoto, SimilarPhotos } from '../../models/media.model';
import { AdminMediaService, MediaService } from '../../services/media.service';
import { formatBytes, formatDateTime } from '../../shared/format';

/**
 * Admin report of photos that look alike although their files differ (resized or re-compressed copies), side by
 * side, with the ones not worth keeping going to the trash.
 */
@Component({
  selector: 'app-admin-similar',
  imports: [RouterLink],
  templateUrl: './admin-similar.component.html',
  styleUrl: './admin-similar.component.css',
})
export class AdminSimilarComponent implements OnInit {
  private readonly adminMediaService = inject(AdminMediaService);
  private readonly mediaService = inject(MediaService);

  readonly levels = [
    { distance: 1, label: 'Nearly identical' },
    { distance: 4, label: 'Very similar' },
    { distance: 8, label: 'Loosely similar' },
  ];
  readonly distance = signal(4);
  readonly report = signal<SimilarPhotos | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** Moved to the trash on this page; still shown, greyed out, so it can be undone. */
  readonly trashed = signal<ReadonlySet<string>>(new Set());
  readonly formatBytes = formatBytes;
  readonly formatDateTime = formatDateTime;

  ngOnInit(): void {
    this.load();
  }

  setDistance(distance: number): void {
    this.distance.set(distance);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.adminMediaService.getSimilar(this.distance()).subscribe({
      next: (report) => {
        this.report.set(report);
        this.trashed.set(new Set());
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to compare the photos.'));
        this.loading.set(false);
      },
    });
  }

  /** The last remaining photo of a group can't be deleted here: that would lose the picture. */
  canTrash(group: { photos: SimilarPhoto[] }): boolean {
    return group.photos.filter((p) => !this.trashed().has(p.id)).length > 1;
  }

  setTrashed(photo: SimilarPhoto, trash: boolean): void {
    this.busy.set(true);
    this.error.set(null);
    const request = trash
      ? this.mediaService.trash([photo.id])
      : this.mediaService.restore([photo.id]);
    request.subscribe({
      next: () => {
        this.trashed.update((current) => {
          const next = new Set(current);
          if (trash) {
            next.add(photo.id);
          } else {
            next.delete(photo.id);
          }
          return next;
        });
        this.busy.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to change this photo.'));
        this.busy.set(false);
      },
    });
  }
}
