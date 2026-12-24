import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  covered,
  MediaDetail,
  MediaFilter,
  MediaSummary,
  SimilarPhoto,
} from '../../models/media.model';
import { MediaService } from '../../services/media.service';
import { SensitiveService } from '../../services/sensitive.service';
import { addDaysIso } from '../../shared/dates';
import { formatDate, formatDuration } from '../../shared/format';

/** How far "days around it" reaches in both directions. */
const NEARBY_DAYS = 3;

/** One way of being related, as library filters. */
interface Relation {
  key: string;
  label: string;
  filter: MediaFilter;
  /** The same filter in the library's URL. */
  query: Record<string, string>;
}

/** The library around a few photos: what else was taken that day or in those days, or has the same tag. */
@Component({
  selector: 'app-related-media',
  imports: [RouterLink],
  templateUrl: './related-media.component.html',
  styleUrl: './related-media.component.css',
})
export class RelatedMediaComponent {
  private readonly mediaService = inject(MediaService);
  private readonly sensitive = inject(SensitiveService);
  private request: Subscription | null = null;

  readonly photos = input.required<SimilarPhoto[]>();
  /** Items the page moved to the trash meanwhile. */
  readonly trashed = input<ReadonlySet<string>>(new Set());
  readonly busy = input(false);
  /** The chosen relation's key; the first one if it doesn't exist (any more). */
  readonly choice = model<string | null>(null);

  /** An item was clicked; `items` is everything shown, to step through. */
  readonly opened = output<{ id: string; items: MediaSummary[] }>();
  readonly restore = output<string>();

  readonly relations = computed<Relation[]>(() => {
    const days = [...new Set(this.photos().map((p) => p.day))].sort();
    const tags = new Map(this.photos().flatMap((p) => p.tags.map((t) => [t.id, t.name] as const)));
    const between = (key: string, label: string, from: string, to: string): Relation => ({
      key,
      label,
      filter: { from, to },
      query: { from, to },
    });
    return [
      ...days.map((day) => between(`day-${day}`, `Same day: ${formatDate(day)}`, day, day)),
      ...[...tags].map(([id, name]) => ({
        key: `tag-${id}`,
        label: `Same tag: ${name}`,
        filter: { tags: [id] },
        query: { tags: String(id) },
      })),
      ...days.map((day) =>
        between(
          `near-${day}`,
          `Within ${NEARBY_DAYS} days of ${formatDate(day)}`,
          addDaysIso(day, -NEARBY_DAYS),
          addDaysIso(day, NEARBY_DAYS),
        ),
      ),
    ];
  });
  readonly relation = computed(
    () => this.relations().find((r) => r.key === this.choice()) ?? this.relations()[0],
  );
  readonly items = signal<MediaSummary[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** The photos this is about, which are among the results too. */
  readonly own = computed(() => new Set(this.photos().map((p) => p.id)));
  readonly nothingElse = computed(
    () => !this.nextCursor() && this.items().every((item) => this.own().has(item.id)),
  );
  readonly formatDuration = formatDuration;

  constructor() {
    // By key: editing one of the photos makes new relation objects, which is no reason to load again.
    toObservable(computed(() => this.relation().key))
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.items.set([]);
        this.nextCursor.set(null);
        this.load();
      });
  }

  /** The first page, or the next one after what is shown. */
  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.request?.unsubscribe();
    this.request = this.mediaService.getPage(this.relation().filter, this.nextCursor()).subscribe({
      next: (page) => {
        this.items.update((items) => [...items, ...page.items]);
        this.nextCursor.set(page.nextCursor);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load related photos.'));
        this.loading.set(false);
      },
    });
  }

  open(item: MediaSummary): void {
    if (item.locked) {
      this.sensitive.whenUnlocked(() => {}); // the page then loads everything again
      return;
    }
    this.opened.emit({
      id: item.id,
      items: this.items().filter((i) => !this.trashed().has(i.id)),
    });
  }

  /** After an edit in the viewer. */
  update(media: MediaDetail): void {
    this.items.update((items) =>
      items.map((item) => {
        if (item.id !== media.id) {
          return item;
        }
        const updated = { ...item, title: media.title, sensitive: media.sensitive };
        return this.sensitive.unlocked() ? updated : covered(updated);
      }),
    );
  }

  label(item: MediaSummary): string {
    const kind = item.type === 'VIDEO' ? 'Video' : 'Photo';
    return item.locked ? `Sensitive, locked: ${kind}` : (item.title ?? kind);
  }
}
