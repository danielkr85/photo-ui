import {
  afterNextRender,
  ApplicationRef,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  covered,
  MediaDay,
  MediaDetail,
  MediaFilter,
  MediaSummary,
  PENDING_STATUSES,
  TimelineMonth,
} from '../../models/media.model';
import { Tag } from '../../models/tag.model';
import { AuthService } from '../../services/auth.service';
import { MediaService } from '../../services/media.service';
import { SensitiveService } from '../../services/sensitive.service';
import { TagService } from '../../services/tag.service';
import { UploadQueueService } from '../../services/upload-queue.service';
import { inBatches } from '../../shared/batches';
import { isIsoDate } from '../../shared/dates';
import { formatDate, formatDuration, formatMonth, formatPeriod } from '../../shared/format';
import { heroTransition } from '../../shared/hero-transition';
import { LongPressDirective } from '../../shared/long-press.directive';
import { MediaViewerComponent } from '../media-viewer/media-viewer.component';
import {
  Period,
  TimelineScrubberComponent,
} from '../timeline-scrubber/timeline-scrubber.component';

/** Days per request while scrolling, and how many of each day's items are shown before "more". */
const DAYS_PER_PAGE = 10;
const SAMPLE_SIZE = 8;
/** Items per request when a day is expanded (the server's maximum). */
const DAY_PAGE_SIZE = 100;
/** How often items still processing are re-checked. */
const PROCESSING_POLL_MS = 4000;

function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

/** Clicking an item's check circle with a mouse, or the item itself with Ctrl or Cmd held (also Ctrl+Enter). */
function startsSelecting(event: Event): boolean {
  const { ctrlKey, metaKey, pointerType } = event as PointerEvent;
  const onCheck = event.target instanceof Element && event.target.closest('.check') !== null;
  // Touch screens don't show the circle until selecting, so a tap there opens the item like anywhere else.
  return ctrlKey || metaKey || (onCheck && pointerType !== 'touch');
}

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
    sensitive: params.get('sensitive') === 'true' || undefined,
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
    sensitive: f.sensitive ? 'true' : null,
  };
}

/**
 * One day on screen: a stable sample of its items until expanded, then the whole day, a page at a time. Keeping
 * the sample means a long day costs 8 thumbnails, not hundreds, until someone asks for it.
 */
export interface LibraryDay {
  date: string;
  label: string;
  count: number;
  /** What /media/days sent, to go back to when collapsing. */
  sample: MediaSummary[];
  items: MediaSummary[];
  expanded: boolean;
  /** Next page of the expanded day; null once all of it is loaded. */
  cursor: string | null;
  loading: boolean;
  error: string | null;
}

function toLibraryDay(day: MediaDay): LibraryDay {
  return {
    date: day.date,
    label: formatDate(day.date),
    count: day.count,
    sample: day.items,
    items: day.items,
    expanded: false,
    cursor: null,
    loading: false,
    error: null,
  };
}

/**
 * Home page: everything the user can see, newest day first. Each day shows a few of its items and expands on
 * request; days load as the user scrolls. Filters live in the URL; a full-screen viewer and bulk tagging of the
 * user's own items.
 */
@Component({
  selector: 'app-library',
  imports: [
    DecimalPipe,
    RouterLink,
    LongPressDirective,
    MediaViewerComponent,
    TimelineScrubberComponent,
  ],
  host: { '[class.with-scrubber]': 'showScrubber()' },
  templateUrl: './library.component.html',
  styleUrl: './library.component.css',
})
export class LibraryComponent implements OnInit {
  private readonly injector = inject(Injector);
  protected readonly auth = inject(AuthService);
  private readonly mediaService = inject(MediaService);
  private readonly tagService = inject(TagService);
  private readonly sensitive = inject(SensitiveService);
  private readonly uploadQueue = inject(UploadQueueService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly appRef = inject(ApplicationRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  readonly filter = computed(() => filterFromParams(this.params()));
  readonly filtering = computed(() =>
    Object.values(filterToParams(this.filter())).some((v) => v !== null),
  );

  private readonly loadedDays = signal<LibraryDay[]>([]);
  /** The days as shown: while locked, sensitive items are covered even if they were loaded unlocked. */
  readonly days = computed(() => {
    const days = this.loadedDays();
    return this.sensitive.unlocked()
      ? days
      : days.map((d) =>
          d.items.some((i) => i.sensitive && !i.locked) ? { ...d, items: d.items.map(covered) } : d,
        );
  });
  /** Everything on screen, in order: what the viewer steps through and the status refresh watches. */
  readonly items = computed(() => this.days().flatMap((d) => d.items));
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
  /** How many items match the filters, anyone's included; null until known. */
  readonly total = computed(() => this.timeline()?.reduce((sum, m) => sum + m.count, 0) ?? null);
  /**
   * The months for the scrubber: whatever period is chosen, it shows all of time, to choose another. Kept while
   * another list loads, so the rail doesn't blink.
   */
  readonly allMonths = signal<TimelineMonth[]>([]);
  /** The scrubber needs at least two months to be any use. */
  readonly showScrubber = computed(() => this.allMonths().length > 1);
  /** The days the list is limited to; null for all of time. */
  readonly period = computed<Period | null>(() => {
    const { from, to } = this.filter();
    return from || to ? { from, to } : null;
  });
  readonly formatPeriod = formatPeriod;
  /** Where the list starts once the filters have changed. */
  private startNext: TimelineMonth | null = null;
  private timelineRequests = new Subscription();
  /** yyyy-MM of the day at the top of the screen, for the scrubber's marker. */
  readonly currentMonth = signal<string | null>(null);
  /** The month the list starts at, or null when it starts at the newest item. */
  readonly startMonth = signal<TimelineMonth | null>(null);
  readonly formatMonth = formatMonth;

  /** What was just moved to the trash, to undo it. */
  readonly trashed = signal<string[]>([]);
  /** Uploads finished since this list was loaded. */
  readonly newUploads = signal(0);

  readonly tagNames = computed(() => new Map(this.tags().map((t) => [t.id, t.name])));

  /** The video whose hover clip is playing (mouse only: touch has no hover). */
  readonly previewing = signal<string | null>(null);
  private previewTimer: ReturnType<typeof setTimeout> | undefined;

  /** After a short rest on a video, plays its clip; passing over the grid doesn't start downloads. */
  startPreview(item: MediaSummary, event: PointerEvent): void {
    clearTimeout(this.previewTimer);
    if (event.pointerType !== 'mouse' || item.type !== 'VIDEO' || !item.clipUrl) {
      return;
    }
    this.previewTimer = setTimeout(() => this.previewing.set(item.id), 250);
  }

  stopPreview(): void {
    clearTimeout(this.previewTimer);
    this.previewing.set(null);
  }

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
  /** "New tag…" is chosen: a name is typed instead, and the tag is created when it's first added. */
  readonly namingTag = signal(false);
  readonly newTagName = signal('');
  readonly bulkSaving = signal(false);
  /** How many of the selected items are done, while a selection too big for one request is saved. */
  readonly bulkProgress = signal<{ done: number; total: number } | null>(null);
  readonly selectingAll = signal(false);
  /** Asking "Move N items to the trash?" before a bulk delete. */
  readonly confirmingTrash = signal(false);
  readonly bulkMessage = signal<{ kind: 'success' | 'info' | 'danger'; text: string } | null>(null);

  private idsRequest: Subscription | null = null;
  private pageRequest: Subscription | null = null;
  private readonly sentinel = viewChild<ElementRef<HTMLElement>>('sentinel');
  private observer: IntersectionObserver | null = null;

  constructor() {
    // Reload from the first page whenever the filters (URL) change.
    effect(() => {
      const filter = this.filter();
      untracked(() => {
        this.reload(filter, this.startNext);
        this.startNext = null;
        this.loadTimeline();
      });
    });
    // Which month is at the top of the screen, at most once a frame.
    let frame = 0;
    const onScroll = () => {
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.updateCurrentMonth();
        });
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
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
    this.sensitive.changes.pipe(takeUntilDestroyed()).subscribe((unlocked) => {
      if (this.filter().q) {
        this.refresh(); // the text search leaves sensitive items out while locked
      } else if (unlocked) {
        this.uncover();
      }
    });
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
    this.loadTimeline();
  }

  private updateCurrentMonth(): void {
    const sections =
      this.host.nativeElement.querySelectorAll<HTMLElement>('section.day[data-date]');
    for (const section of Array.from(sections)) {
      if (section.getBoundingClientRect().bottom > 80) {
        this.currentMonth.set(section.dataset['date']!.slice(0, 7));
        return;
      }
    }
  }

  /** Loaded with every new list, so the scrubber and the menu fit the current filters. */
  loadTimeline(): void {
    this.timeline.set(null);
    this.timelineError.set(false);
    this.timelineRequests.unsubscribe();
    this.timelineRequests = new Subscription();
    const filter = this.filter();
    const load = (of: MediaFilter, use: (months: TimelineMonth[]) => void, failed: () => void) =>
      this.timelineRequests.add(
        this.mediaService
          .getTimeline(of)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({ next: use, error: failed }),
      );
    load(
      filter,
      (months) => {
        this.timeline.set(months);
        if (!this.period()) {
          this.allMonths.set(months);
        }
      },
      () => this.timelineError.set(true),
    );
    if (this.period()) {
      load(
        { ...filter, from: undefined, to: undefined },
        (months) => this.allMonths.set(months),
        () => {}, // the rail keeps what it has; the list reports its own errors
      );
    }
  }

  jumpTo(month: TimelineMonth): void {
    const { from, to } = this.period() ?? {};
    if ((from && month.month < from.slice(0, 7)) || (to && month.month > to.slice(0, 7))) {
      // Outside the chosen period: that's over then.
      this.startNext = month;
      this.setFilter({ from: undefined, to: undefined });
    } else {
      this.reload(this.filter(), month);
    }
    window.scrollTo({ top: 0 });
  }

  showPeriod(period: Period): void {
    this.setFilter({ from: period.from, to: period.to });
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
    this.confirmingTrash.set(false);
    const ids = [...this.selected()];
    let done = 0;
    this.startSaving(ids.length);
    inBatches(ids, (batch) => this.mediaService.trash(batch)).subscribe({
      next: (count) => this.bulkProgress.set({ done: (done = count), total: ids.length }),
      complete: () => {
        this.bulkSaving.set(false);
        this.stopSelecting();
        this.removeTrashed(ids);
      },
      error: (err) => {
        this.bulkSaving.set(false);
        if (done > 0) {
          this.removeTrashed(ids.slice(0, done)); // offers Undo for those
        }
        this.bulkMessage.set({
          kind: 'danger',
          text: this.partlyDone(done, ids.length, apiErrorMessage(err, 'Failed to delete.')),
        });
      },
    });
  }

  undoTrash(): void {
    const ids = this.trashed();
    inBatches(ids, (batch) => this.mediaService.restore(batch)).subscribe({
      next: (done) => this.trashed.set(ids.slice(done)), // what's left to undo if a later request fails
      complete: () => this.refresh(),
      error: (err) => this.error.set(apiErrorMessage(err, 'Failed to restore the items.')),
    });
  }

  private removeTrashed(ids: string[]): void {
    const gone = new Set(ids);
    if (this.items().filter((i) => gone.has(i.id)).length < gone.size) {
      // Some aren't on screen ("select all"), so the days' counts can't be worked out here.
      this.trashed.set(ids);
      this.refresh();
      return;
    }
    this.loadedDays.update((days) =>
      days
        .map((d) => {
          const removed = d.items.filter((i) => gone.has(i.id)).length;
          return removed === 0
            ? d
            : {
                ...d,
                count: d.count - removed,
                items: d.items.filter((i) => !gone.has(i.id)),
                sample: d.sample.filter((i) => !gone.has(i.id)),
              };
        })
        .filter((d) => d.count > 0),
    );
    this.trashed.set(ids);
    if (this.items().length === 0) {
      this.loadMore();
    }
  }

  // --- viewer ---

  open(item: MediaSummary, cell: HTMLElement, event: Event): void {
    if (this.selecting()) {
      this.toggleSelected(item);
      return;
    }
    if (item.mine && startsSelecting(event)) {
      this.quickSelect(item, cell);
      return;
    }
    if (item.locked) {
      this.sensitive.whenUnlocked(() => this.viewing.set(item.id));
      return;
    }
    this.withHeroTransition(item.id, () => this.viewing.set(item.id), 'open');
  }

  /** Closes the viewer, shrinking the photo back into its thumbnail. */
  closeViewer(): void {
    const id = this.viewing();
    if (id) {
      this.withHeroTransition(id, () => this.viewing.set(null), 'close');
    }
  }

  private withHeroTransition(id: string, update: () => void, direction: 'open' | 'close'): void {
    const picture = this.host.nativeElement.querySelector<HTMLElement>(
      `[data-media-id="${CSS.escape(id)}"] img`,
    );
    heroTransition(picture, update, direction, this.appRef);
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
    this.replaceItems(
      new Map([
        [
          detail.id,
          (i: MediaSummary) => ({
            ...i,
            title: detail.title,
            takenAt: detail.takenAt,
            ownerId: detail.owner.id,
            mine: detail.mine,
            sensitive: detail.sensitive,
            locked: false,
            status: detail.status,
            thumbUrl: detail.thumbUrl,
            width: detail.width,
            height: detail.height,
          }),
        ],
      ]),
    );
  }

  // --- days ---

  /** Loads the whole day (first page) in place of its sample, or the next page of it. */
  expand(day: LibraryDay): void {
    if (day.loading) {
      return;
    }
    const more = day.expanded;
    this.patchDay(day.date, () => ({ loading: true, error: null }));
    this.mediaService
      .getPage(
        { ...this.filter(), from: day.date, to: day.date },
        more ? day.cursor : null,
        DAY_PAGE_SIZE,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) =>
          this.patchDay(day.date, (d) => ({
            items: more ? [...d.items, ...page.items] : page.items,
            expanded: true,
            cursor: page.nextCursor,
            loading: false,
          })),
        error: (err) =>
          this.patchDay(day.date, () => ({
            loading: false,
            error: apiErrorMessage(err, 'Failed to load the rest of this day.'),
          })),
      });
  }

  /** Back to the sample (keeps the page short after looking through a big day). */
  collapse(day: LibraryDay): void {
    this.patchDay(day.date, (d) => ({
      items: d.sample,
      expanded: false,
      cursor: null,
      error: null,
    }));
  }

  /** How many of the day's items aren't on screen. */
  hidden(day: LibraryDay): number {
    return Math.max(0, day.count - day.items.length);
  }

  private patchDay(date: string, change: (day: LibraryDay) => Partial<LibraryDay>): void {
    this.loadedDays.update((days) =>
      days.map((d) => (d.date === date ? { ...d, ...change(d) } : d)),
    );
  }

  /** Applies changes by id wherever the item appears (shown items and the kept sample). */
  private replaceItems(changes: Map<string, (item: MediaSummary) => MediaSummary>): void {
    const apply = (list: MediaSummary[]) => {
      let touched = false;
      const next = list.map((i) => {
        const change = changes.get(i.id);
        if (!change) {
          return i;
        }
        touched = true;
        return change(i);
      });
      return touched ? next : list;
    };
    this.loadedDays.update((days) =>
      days.map((d) => {
        const items = apply(d.items);
        const sample = apply(d.sample);
        return items === d.items && sample === d.sample ? d : { ...d, items, sample };
      }),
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

  /** Selects (or unselects) an item from anywhere in the list, starting to select if needed. */
  quickSelect(item: MediaSummary, cell: HTMLElement): void {
    if (!this.selecting()) {
      this.stopPreview();
      this.keepInPlace(cell);
      this.startSelecting();
    }
    this.toggleSelected(item);
  }

  stopSelecting(): void {
    const days = [...this.host.nativeElement.querySelectorAll<HTMLElement>('.day')];
    const shown = days.find((day) => day.getBoundingClientRect().bottom > 0);
    if (shown && window.scrollY > 0) {
      this.keepInPlace(shown);
    }
    this.selecting.set(false);
    this.clearSelection();
  }

  /** The bulk bar pushes the list down when it appears; not every browser makes up for that by itself. */
  private keepInPlace(element: HTMLElement): void {
    const top = element.getBoundingClientRect().top;
    afterNextRender(
      () => {
        // An item near the top of the screen moves down far enough not to end up behind the bar.
        const bar = this.host.nativeElement.querySelector('.bulk-bar')?.getBoundingClientRect();
        const wanted = bar ? Math.max(top, bar.bottom + 8) : top;
        const moved = element.getBoundingClientRect().top - wanted;
        if (moved) {
          window.scrollTo({ top: window.scrollY + moved, behavior: 'instant' });
        }
      },
      { injector: this.injector },
    );
  }

  clearSelection(): void {
    this.idsRequest?.unsubscribe();
    this.selectingAll.set(false);
    this.confirmingTrash.set(false);
    this.selected.set(new Set());
  }

  /** Selects every item of the user's that matches the filters, on screen or not; some can then be unselected. */
  selectAll(): void {
    this.selecting.set(true);
    this.bulkMessage.set(null);
    this.idsRequest?.unsubscribe();
    this.selectingAll.set(true);
    this.idsRequest = this.mediaService
      .getOwnIds(this.filter())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ids) => {
          this.selected.set(new Set(ids));
          this.selectingAll.set(false);
          if (ids.length === 0) {
            this.bulkMessage.set({
              kind: 'info',
              text: 'None of these items are yours. Only the owner can tag an item.',
            });
          }
        },
        error: (err) => {
          this.selectingAll.set(false);
          this.bulkMessage.set({
            kind: 'danger',
            text: apiErrorMessage(err, 'Failed to select the items.'),
          });
        },
      });
  }

  chooseBulkTag(value: string): void {
    this.namingTag.set(value === 'new');
    this.bulkTagId.set(value && value !== 'new' ? +value : null);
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

  selectDay(day: LibraryDay): void {
    this.selected.update((current) => {
      const next = new Set(current);
      day.items.filter((i) => i.mine).forEach((i) => next.add(i.id));
      return next;
    });
  }

  /** Adds the typed tag to the selected items: an existing one by name (case-insensitive), or a new one. */
  addNamedTag(): void {
    const name = this.newTagName().trim().replace(/\s+/g, ' ');
    if (!name || this.selected().size === 0 || this.bulkSaving()) {
      return;
    }
    const use = (tag: Tag) => {
      this.namingTag.set(false);
      this.newTagName.set('');
      this.bulkTagId.set(tag.id);
      this.bulkTag('add');
    };
    const existing = this.tags().find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      use(existing);
      return;
    }
    this.bulkSaving.set(true);
    this.bulkMessage.set(null);
    this.tagService.createTag({ name }).subscribe({
      next: (tag) => {
        this.onTagCreated(tag);
        use(tag);
      },
      error: (err) => {
        this.bulkSaving.set(false);
        this.bulkMessage.set({
          kind: 'danger',
          text: apiErrorMessage(err, 'Failed to create the tag.'),
        });
      },
    });
  }

  bulkTag(action: 'add' | 'remove'): void {
    const tagId = this.bulkTagId();
    const ids = [...this.selected()];
    if (tagId === null || ids.length === 0) {
      return;
    }
    let done = 0;
    this.startSaving(ids.length);
    inBatches(ids, (mediaIds) =>
      this.mediaService.bulkTags({
        mediaIds,
        add: action === 'add' ? [tagId] : [],
        remove: action === 'remove' ? [tagId] : [],
      }),
    ).subscribe({
      next: (count) => this.bulkProgress.set({ done: (done = count), total: ids.length }),
      complete: () => {
        const name = this.tagNames().get(tagId) ?? 'the tag';
        this.bulkMessage.set({
          kind: 'success',
          text: `${action === 'add' ? 'Added' : 'Removed'} “${name}” ${action === 'add' ? 'to' : 'from'} ${formatCount(done)} ${done === 1 ? 'item' : 'items'}.`,
        });
        this.bulkSaving.set(false);
        this.refreshIfFilteredByTag();
      },
      error: (err) => {
        this.bulkMessage.set({
          kind: 'danger',
          text: this.partlyDone(
            done,
            ids.length,
            apiErrorMessage(err, 'Failed to update the tags.'),
          ),
        });
        this.bulkSaving.set(false);
        if (done > 0) {
          this.refreshIfFilteredByTag();
        }
      },
    });
  }

  /** Covers the selected items for everyone until they enter their PIN, or stops that. */
  bulkSensitive(sensitive: boolean): void {
    const ids = [...this.selected()];
    if (ids.length === 0) {
      return;
    }
    const save = () => {
      let done = 0;
      this.startSaving(ids.length);
      const finish = () => {
        this.bulkSaving.set(false);
        const changed = new Set(ids.slice(0, done));
        if (this.filter().sensitive && !sensitive && done > 0) {
          this.refresh();
        } else if (sensitive) {
          this.replaceItems(
            new Map([...changed].map((id) => [id, (i: MediaSummary) => ({ ...i, sensitive })])),
          );
        } else {
          this.updateItems((i) => changed.has(i.id));
        }
      };
      inBatches(ids, (batch) => this.mediaService.setSensitive(batch, sensitive)).subscribe({
        next: (count) => this.bulkProgress.set({ done: (done = count), total: ids.length }),
        complete: () => {
          finish();
          this.bulkMessage.set({
            kind: 'success',
            text:
              `${formatCount(done)} ${done === 1 ? 'item is' : 'items are'} ` +
              (!sensitive
                ? 'no longer sensitive.'
                : this.sensitive.unlocked()
                  ? 'now sensitive, and will be covered once you lock them again.'
                  : 'now sensitive and covered.'),
          });
        },
        error: (err) => {
          finish();
          this.bulkMessage.set({
            kind: 'danger',
            text: this.partlyDone(done, ids.length, apiErrorMessage(err, 'Failed to update.')),
          });
        },
      });
    };
    if (sensitive) {
      this.sensitive.whenPinSet(save);
    } else {
      this.sensitive.whenUnlocked(save);
    }
  }

  private startSaving(total: number): void {
    this.bulkSaving.set(true);
    this.bulkMessage.set(null);
    this.bulkProgress.set({ done: 0, total });
  }

  private partlyDone(done: number, total: number, reason: string): string {
    reason = reason.replace(/\.?$/, '.'); // server messages come without a full stop
    return done === 0
      ? `${reason} Nothing was changed.`
      : `${reason} ${formatCount(done)} of ${formatCount(total)} items were changed before that.`;
  }

  /** Tag filters may no longer match what's on screen. */
  private refreshIfFilteredByTag(): void {
    const f = this.filter();
    if (f.tags?.length || f.untagged) {
      this.refresh();
    }
  }

  private reload(filter: MediaFilter, from: TimelineMonth | null = null): void {
    this.startMonth.set(from);
    this.loadedDays.set([]);
    this.currentMonth.set(null);
    this.nextCursor.set(null);
    this.loaded.set(false);
    this.newUploads.set(0);
    this.clearSelection();
    this.fetch(filter, from?.cursor ?? null);
  }

  private fetch(filter: MediaFilter, cursor: string | null): void {
    this.pageRequest?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.pageRequest = this.mediaService
      .getDays(filter, cursor, DAYS_PER_PAGE, SAMPLE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          // reload() empties the list
          this.loadedDays.update((days) => [...days, ...page.days.map(toLibraryDay)]);
          if (!this.currentMonth() || !cursor) {
            this.currentMonth.set(page.days[0]?.date.slice(0, 7) ?? null);
          }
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

  /** Fetches the pictures of the items that were loaded while locked. */
  private uncover(): void {
    this.updateItems((i) => i.locked);
  }

  /** Loads the matching items on this page again, 100 per request. */
  private updateItems(which: (item: MediaSummary) => boolean): void {
    const ids = [
      ...new Set(
        this.loadedDays()
          .flatMap((d) => [...d.items, ...d.sample])
          .filter(which)
          .map((i) => i.id),
      ),
    ];
    for (let start = 0; start < ids.length; start += 100) {
      this.mediaService
        .getSummaries(ids.slice(start, start + 100))
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (summaries) => this.replaceItems(new Map(summaries.map((s) => [s.id, () => s]))),
          error: (err) => this.error.set(apiErrorMessage(err, 'Failed to load some items.')),
        });
    }
  }

  /**
   * Items that were still importing or processing get their thumbnails as soon as they are ready: one request for
   * up to 100 of them, rather than one per item.
   */
  private refreshProcessing(): void {
    const ids = [
      ...new Set(
        this.items()
          .filter((i) => PENDING_STATUSES.includes(i.status))
          .map((i) => i.id),
      ),
    ].slice(0, 100);
    if (ids.length === 0) {
      return;
    }
    this.mediaService
      .getSummaries(ids)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Also shows an import moving on to processing.
        next: (summaries) => this.replaceItems(new Map(summaries.map((s) => [s.id, () => s]))),
        error: () => {}, // try again on the next tick
      });
  }
}
