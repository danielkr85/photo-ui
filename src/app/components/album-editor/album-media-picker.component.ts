import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import { covered, MediaFilter, MediaSummary, MediaType } from '../../models/media.model';
import { MediaService } from '../../services/media.service';
import { SensitiveService } from '../../services/sensitive.service';
import { AlbumEditorStore } from './album-editor.store';

/** Photos and videos from the library to click or drag onto the page. */
@Component({
  selector: 'app-album-media-picker',
  templateUrl: './album-media-picker.component.html',
  styleUrl: './album-media-picker.component.css',
})
export class AlbumMediaPickerComponent {
  private readonly mediaService = inject(MediaService);
  private readonly sensitive = inject(SensitiveService);
  readonly store = inject(AlbumEditorStore);

  readonly items = signal<MediaSummary[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Only the album owner's own items can be shown to others, so those come first. */
  readonly filter = signal<MediaFilter>({ owner: 'me' });
  private request: Subscription | undefined;

  constructor() {
    this.load(null);
    this.sensitive.changes.pipe(takeUntilDestroyed()).subscribe((unlocked) => {
      if (unlocked) {
        this.load(null);
      } else {
        this.items.update((items) => items.map(covered));
      }
    });
  }

  setFilter(change: Partial<MediaFilter>): void {
    this.filter.update((f) => ({ ...f, ...change }));
    this.load(null);
  }

  setType(type: string): void {
    this.setFilter({ type: (type as MediaType) || undefined });
  }

  load(cursor: string | null): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.mediaService.getPage(this.filter(), cursor).subscribe({
      next: (page) => {
        const ready = page.items.filter((i) => i.status === 'READY');
        this.items.update((items) => (cursor ? [...items, ...ready] : ready));
        this.nextCursor.set(page.nextCursor);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load the library.'));
        this.loading.set(false);
      },
    });
  }

  choose(item: MediaSummary): void {
    if (item.locked) {
      this.sensitive.whenUnlocked(() => undefined); // loads the list again through `changes`
    } else {
      this.store.addMedia(item);
    }
  }

  drag(event: DragEvent, item: MediaSummary): void {
    if (item.locked) {
      event.preventDefault();
      return;
    }
    event.dataTransfer?.setData('text/plain', item.id); // Firefox drags nothing without data
    this.store.dragged = { media: item };
  }

  label(item: MediaSummary): string {
    const what = item.type === 'VIDEO' ? 'video' : 'photo';
    return item.locked
      ? `Sensitive, locked ${what}: unlock`
      : `Add ${what}${item.title ? ` ${item.title}` : ''}, ${item.takenAt.slice(0, 10)}` +
          (this.store.placed().has(item.id) ? ', already in the album' : '');
  }
}
