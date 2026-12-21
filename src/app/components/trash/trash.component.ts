import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../models/api-error.model';
import { MediaSummary } from '../../models/media.model';
import { AuthService } from '../../services/auth.service';
import { MediaService } from '../../services/media.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Deleted items (the user's own; admins see everyone's) until the server removes them for good. */
@Component({
  selector: 'app-trash',
  imports: [RouterLink],
  templateUrl: './trash.component.html',
  styleUrl: './trash.component.css',
})
export class TrashComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly mediaService = inject(MediaService);

  readonly items = signal<MediaSummary[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly restoring = signal(false);

  ngOnInit(): void {
    this.load(null);
  }

  loadMore(): void {
    this.load(this.nextCursor());
  }

  toggle(id: string): void {
    this.selected.update((current) => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  selectAll(): void {
    this.selected.set(new Set(this.items().map((i) => i.id)));
  }

  restore(): void {
    const ids = [...this.selected()];
    this.restoring.set(true);
    this.error.set(null);
    this.message.set(null);
    this.mediaService.restore(ids).subscribe({
      next: ({ updated }) => {
        const restored = new Set(ids);
        this.items.update((items) => items.filter((i) => !restored.has(i.id)));
        this.selected.set(new Set());
        this.message.set(`${updated} ${updated === 1 ? 'item' : 'items'} restored to the library.`);
        this.restoring.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to restore the items. Nothing was changed.'));
        this.restoring.set(false);
      },
    });
  }

  /** "5 days left"; the server purges hourly, so the last day reads "today". */
  timeLeft(item: MediaSummary): string {
    const left = (Date.parse(item.purgeAt!) - Date.now()) / DAY_MS;
    const days = Math.round(left);
    return left < 1 ? 'Removed today' : days === 1 ? '1 day left' : `${days} days left`;
  }

  private load(cursor: string | null): void {
    this.loading.set(true);
    this.error.set(null);
    this.mediaService.getPage({ trash: true }, cursor).subscribe({
      next: (page) => {
        this.items.update((items) => (cursor ? [...items, ...page.items] : page.items));
        this.nextCursor.set(page.nextCursor);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load the trash.'));
        this.loading.set(false);
      },
    });
  }
}
