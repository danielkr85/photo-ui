import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { forkJoin, Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  MediaDetail,
  MediaFilter,
  MediaSummary,
  PENDING_STATUSES,
  TimelineMonth,
} from '../../models/media.model';
import { Tag } from '../../models/tag.model';
import { AuthService } from '../../services/auth.service';
import { MediaService } from '../../services/media.service';
import { TagService } from '../../services/tag.service';
import { UploadQueueService } from '../../services/upload-queue.service';
import { isIsoDate } from '../../shared/dates';
import { formatDay, formatDuration, formatMonth, localDayKey } from '../../shared/format';
import { MediaViewerComponent } from '../media-viewer/media-viewer.component';

const PAGE_SIZE = 60;
/** How often items still processing are re-checked. */
const PROCESSING_POLL_MS = 4000;

/** Library filters as they appear in the URL (so filtered views can be bookmarked and survive reloads). */
export function filterFromParams(params: ParamMap): MediaFilter {
  const tags = (params.get('tags') ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const owner = params.get('owner');
  const type = params.get('type');
  return {
    q: params.get('q') ?? undefined,
    type: type === 'PHOTO' || type === 'VIDEO' ? type : undefined,
    from: isIsoDate(params.get('from')) ? params.get('from')! : undefined,
    to: isIsoDate(params.get('to')) ? params.get('to')! : undefined,
    tags: tags.length ? tags : undefined,
    tagMode: params.get('tagMode') === 'all' ? 'all' : 'any',
    owner: owner === 'me' || owner === 'others' ? owner : undefined,
    untagged: params.get('untagged') === 'true' || undefined,
    camera: params.get('camera') || undefined,
    hasLocation: params.get('hasLocation') === 'true' || undefined,
  };
}

function filterToParams(f: MediaFilter): Record<string, string | null> {
  return {
    q: f.q?.trim() || null,
    type: f.type ?? null,
    from: f.from || null,
    to: f.to || null,
    tags: f.tags?.length ? f.tags.join(',') : null,
    tagMode: f.tags?.length && f.tagMode === 'all' ? 'all' : null,
    owner: f.owner || null,
    untagged: f.untagged ? 'true' : null,
    camera: f.camera || null,
    hasLocation: f.hasLocation ? 'true' : null,
  };
}

interface DayGroup {
  key: string;
  label: string;
  items: MediaSummary[];
}

/**
 * Home page: everything the user can see, newest first, grouped by day, with filters in the URL, endless
 * scrolling (keyset pages), a full-screen viewer and bulk tagging of the user's own items.
 */
@Component({
  selector: 'app-library',
  imports: [RouterLink, MediaViewerComponent],
  templateUrl: './library.component.html',
  styleUrl: './library.component.css',
})
export class LibraryComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly mediaService = inject(MediaService);
  private readonly tagService = inject(TagService);
  private readonly uploadQueue = inject(UploadQueueService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  readonly filter = computed(() => filterFromParams(this.params()));
  readonly filtering = computed(() =>
    Object.values(filterToParams(this.filter())).some((v) => v !== null),
  );

  readonly items = signal<MediaSummary[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly loaded = signal(false);
  readonly tags = signal<Tag[]>([]);
  readonly cameras = signal<string[]>([]);
  /** Also offers the camera from the URL, so the select shows it before (or without) the facets. */
  readonly cameraOptions = computed(() => {
    const current = this.filter().camera;
    return current && !this.cameras().includes(current)
      ? [current, ...this.cameras()]
      : this.cameras();
  });
  readonly showFilters = signal(false);

  // Jumping to a month
  /** Months with items for the current filters; null until the menu is opened. */
  readonly timeline = signal<TimelineMonth[] | null>(null);
  readonly timelineError = signal(false);
  readonly years = computed(() => {
    const years: { year: string; months: TimelineMonth[] }[] = [];
    for (const month of this.timeline() ?? []) {
      const year = month.month.slice(0, 4);
      if (years.at(-1)?.year !== year) {
        years.push({ year, months: [] });
      }
      years.at(-1)!.months.push(month);
    }
    return years;
  });
  /** The month the list starts at, or null when it starts at the newest item. */
  readonly startMonth = signal<TimelineMonth | null>(null);
  readonly formatMonth = formatMonth;

  /** What was just moved to the trash, to undo it. */
  readonly trashed = signal<string[]>([]);
  /** Uploads finished since this list was loaded. */
  readonly newUploads = signal(0);

  readonly days = computed<DayGroup[]>(() => {
    const groups: DayGroup[] = [];
    for (const item of this.items()) {
      const key = localDayKey(item.takenAt);
      const last = groups.at(-1);
      if (last?.key === key) {
        last.items.push(item);
      } else {
        groups.push({ key, label: formatDay(item.takenAt), items: [item] });
      }
    }
    return groups;
  });
  readonly tagNames = computed(() => new Map(this.tags().map((t) => [t.id, t.name])));

  // Viewer
  readonly viewing = signal<string | null>(null);
  readonly viewIndex = computed(() => {
    const id = this.viewing();
    return id ? this.items().findIndex((i) => i.id === id) : -1;
  });

  // Bulk tagging of the user's own items
  readonly selecting = signal(false);
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly bulkTagId = signal<number | null>(null);
  readonly bulkSaving = signal(false);
  readonly bulkMessage = signal<{ kind: 'success' | 'danger'; text: string } | null>(null);

  private pageRequest: Subscription | null = null;
  private readonly sentinel = viewChild<ElementRef<HTMLElement>>('sentinel');
  private observer: IntersectionObserver | null = null;

  constructor() {
    // Reload from the first page whenever the filters (URL) change.
    effect(() => {
      const filter = this.filter();
      untracked(() => this.reload(filter));
    });
    // Offer a refresh when uploads finish while the library is open.
    let seen = this.uploadQueue.completed();
    effect(() => {
      const completed = this.uploadQueue.completed();
      if (completed > seen) {
        untracked(() => this.newUploads.update((n) => n + completed - seen));
        seen = completed;
      }
    });
    // Endless scrolling: load the next page when the sentinel below the grid comes into view.
    effect(() => {
      const el = this.sentinel()?.nativeElement;
      this.observer?.disconnect();
      if (el && typeof IntersectionObserver !== 'undefined') {
        this.observer = new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              this.loadMore();
            }
          },
          { rootMargin: '800px' },
        );
        this.observer.observe(el);
      }
    });
    this.destroyRef.onDestroy(() => this.observer?.disconnect());
  }

  ngOnInit(): void {
    this.tagService.getTags().subscribe({
      next: (tags) => this.tags.set(tags),
      error: () => {}, // filters and pickers just show no tags; the grid reports its own errors
    });
    this.mediaService.getFacets().subscribe({
      next: ({ cameras }) => this.cameras.set(cameras),
      error: () => {}, // the camera filter just offers nothing
    });
    const timer = setInterval(() => this.refreshProcessing(), PROCESSING_POLL_MS);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  setFilter(changes: Partial<MediaFilter>): void {
    const next = { ...this.filter(), ...changes };
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: filterToParams(next),
      replaceUrl: true,
    });
  }

  toggleTagFilter(id: number, on: boolean): void {
    const current = this.filter().tags ?? [];
    const tags = on ? [...current, id] : current.filter((t) => t !== id);
    this.setFilter({ tags: tags.length ? tags : undefined });
  }

  clearFilters(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  refresh(): void {
    this.reload(this.filter());
  }

  /** Loaded when the menu opens, so it always fits the current filters. */
  loadTimeline(): void {
    this.timeline.set(null);
    this.timelineError.set(false);
    this.mediaService
      .getTimeline(this.filter())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (months) => this.timeline.set(months),
        error: () => this.timelineError.set(true),
      });
  }

  jumpTo(month: TimelineMonth): void {
    this.reload(this.filter(), month);
    window.scrollTo({ top: 0 });
  }

  retry(): void {
    this.error.set(null);
    if (this.items().length) {
      this.loadMore();
    } else {
      this.refresh();
    }
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (!cursor || this.loading() || this.error()) {
      return;
    }
    this.fetch(this.filter(), cursor);
  }

  // --- trash ---

  /** From the viewer: shows the next item, or the previous one at the end. */
  onTrashed(media: MediaDetail): void {
    const index = this.viewIndex();
    const neighbour = this.items()[index + 1] ?? this.items()[index - 1] ?? null;
    this.viewing.set(neighbour?.id ?? null);
    this.removeTrashed([media.id]);
  }

  trashSelected(): void {
    const ids = [...this.selected()];
    this.bulkSaving.set(true);
    this.bulkMessage.set(null);
    this.mediaService.trash(ids).subscribe({
      next: () => {
        this.bulkSaving.set(false);
        this.stopSelecting();
        this.removeTrashed(ids);
      },
      error: (err) => {
        this.bulkMessage.set({
          kind: 'danger',
          text: apiErrorMessage(err, 'Failed to delete the items. Nothing was changed.'),
        });
        this.bulkSaving.set(false);
      },
    });
  }

  undoTrash(): void {
    this.mediaService.restore(this.trashed()).subscribe({
      next: () => {
        this.trashed.set([]);
        this.refresh();
      },
      error: (err) => this.error.set(apiErrorMessage(err, 'Failed to restore the items.')),
    });
  }

  private removeTrashed(ids: string[]): void {
    const gone = new Set(ids);
    this.items.update((items) => items.filter((i) => !gone.has(i.id)));
    this.trashed.set(ids);
    if (this.items().length === 0) {
      this.loadMore();
    }
  }

  // --- viewer ---

  open(item: MediaSummary): void {
    if (this.selecting()) {
      this.toggleSelected(item);
      return;
    }
    this.viewing.set(item.id);
  }

  step(delta: number): void {
    const next = this.items()[this.viewIndex() + delta];
    if (next) {
      this.viewing.set(next.id);
      if (delta > 0 && this.viewIndex() >= this.items().length - 5) {
        this.loadMore();
      }
    }
  }

  onChanged(detail: MediaDetail): void {
    this.items.update((items) =>
      items.map((i) =>
        i.id === detail.id
          ? {
              ...i,
              title: detail.title,
              takenAt: detail.takenAt,
              ownerId: detail.owner.id,
              mine: detail.mine,
              status: detail.status,
              thumbUrl: detail.thumbUrl,
              width: detail.width,
              height: detail.height,
            }
          : i,
      ),
    );
  }

  onTagCreated(tag: Tag): void {
    this.tags.update((tags) =>
      [...tags.filter((t) => t.id !== tag.id), tag].sort((a, b) => a.name.localeCompare(b.name)),
    );
  }

  // --- selection and bulk tags ---

  startSelecting(): void {
    this.selecting.set(true);
    this.selected.set(new Set());
    this.bulkMessage.set(null);
  }

  stopSelecting(): void {
    this.selecting.set(false);
    this.selected.set(new Set());
  }

  toggleSelected(item: MediaSummary): void {
    if (!item.mine) {
      return; // only the owner tags an item
    }
    this.selected.update((current) => {
      const next = new Set(current);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      return next;
    });
  }

  selectDay(day: DayGroup): void {
    this.selected.update((current) => {
      const next = new Set(current);
      day.items.filter((i) => i.mine).forEach((i) => next.add(i.id));
      return next;
    });
  }

  bulkTag(action: 'add' | 'remove'): void {
    const tagId = this.bulkTagId();
    const mediaIds = [...this.selected()];
    if (tagId === null || mediaIds.length === 0) {
      return;
    }
    this.bulkSaving.set(true);
    this.bulkMessage.set(null);
    this.mediaService
      .bulkTags({
        mediaIds,
        add: action === 'add' ? [tagId] : [],
        remove: action === 'remove' ? [tagId] : [],
      })
      .subscribe({
        next: ({ updated }) => {
          const name = this.tagNames().get(tagId) ?? 'the tag';
          this.bulkMessage.set({
            kind: 'success',
            text: `${action === 'add' ? 'Added' : 'Removed'} “${name}” ${action === 'add' ? 'to' : 'from'} ${updated} ${updated === 1 ? 'item' : 'items'}.`,
          });
          this.bulkSaving.set(false);
          // Tag filters may no longer match what's on screen.
          const f = this.filter();
          if (f.tags?.length || f.untagged) {
            this.refresh();
          }
        },
        error: (err) => {
          this.bulkMessage.set({
            kind: 'danger',
            text: apiErrorMessage(err, 'Failed to update the tags. Nothing was changed.'),
          });
          this.bulkSaving.set(false);
        },
      });
  }

  private reload(filter: MediaFilter, from: TimelineMonth | null = null): void {
    this.startMonth.set(from);
    this.items.set([]);
    this.nextCursor.set(null);
    this.loaded.set(false);
    this.newUploads.set(0);
    this.selected.set(new Set());
    this.fetch(filter, from?.cursor ?? null);
  }

  private fetch(filter: MediaFilter, cursor: string | null): void {
    this.pageRequest?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.pageRequest = this.mediaService
      .getPage(filter, cursor, PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.items.update((items) => [...items, ...page.items]); // reload() empties the list
          this.nextCursor.set(page.nextCursor);
          this.loading.set(false);
          this.loaded.set(true);
        },
        error: (err) => {
          this.error.set(apiErrorMessage(err, 'Failed to load the library.'));
          this.loading.set(false);
          this.loaded.set(true);
        },
      });
  }

  /** "1:05" or "1:02:03" for a video's length. */
  readonly formatDuration = formatDuration;

  /** Items that were still importing or processing get their thumbnails as soon as they are ready. */
  private refreshProcessing(): void {
    const processing = this.items()
      .filter((i) => i.status === 'PROCESSING' || i.status === 'IMPORTING')
      .slice(0, 10);
    if (processing.length === 0) {
      return;
    }
    forkJoin(processing.map((i) => this.mediaService.getMedia(i.id)))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (details) =>
          details
            .filter((d) => !PENDING_STATUSES.includes(d.status))
            .forEach((d) => this.onChanged(d)),
        error: () => {}, // try again on the next tick
      });
  }
}
