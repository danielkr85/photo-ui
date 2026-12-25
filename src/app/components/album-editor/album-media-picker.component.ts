import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  covered,
  MediaFilter,
  MediaSummary,
  MediaType,
  TimelineMonth,
} from '../../models/media.model';
import { MediaService } from '../../services/media.service';
import { SensitiveService } from '../../services/sensitive.service';
import { lastDayOfMonth, toIsoDate } from '../../shared/dates';
import { formatPeriod } from '../../shared/format';
import {
  Period,
  TimelineScrubberComponent,
} from '../timeline-scrubber/timeline-scrubber.component';
import { AlbumEditorStore } from './album-editor.store';
import { AlbumMediaPreviewComponent } from './album-media-preview.component';

/** How close to the end of the list (px) the next photos are loaded. */
const LOAD_AHEAD_PX = 400;

/**
 * Photos and videos from the library to click or drag onto the page. The library's time slider lies beside them: a
 * click goes to a month, dragging marks a period. The magnifier on a photo shows it large first.
 */
@Component({
  selector: 'app-album-media-picker',
  imports: [AlbumMediaPreviewComponent, TimelineScrubberComponent],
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

  // Time
  /** The months with items for the filters, whatever part of them is listed. */
  readonly months = signal<TimelineMonth[]>([]);
  readonly showScrubber = computed(() => this.months().length > 1);
  /** Marked on the slider; null for all of time. */
  readonly period = signal<Period | null>(null);
  /** The month (yyyy-MM) the list starts at, going back from there; null for the newest. */
  readonly start = signal<string | null>(null);
  /** The days that are listed. */
  readonly range = computed<Period | null>(() => {
    const [period, start] = [this.period(), this.start()];
    const ends = [period?.to, start && lastDayOfMonth(start)].filter((d) => !!d) as string[];
    return period || start ? { from: period?.from, to: ends.sort()[0] } : null;
  });
  /** The month at the top of the list, for the slider's marker. */
  readonly currentMonth = signal<string | null>(null);
  readonly formatPeriod = formatPeriod;
  private timelineRequest: Subscription | undefined;
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');

  constructor() {
    this.reload();
    this.sensitive.changes.pipe(takeUntilDestroyed()).subscribe((unlocked) => {
      if (unlocked) {
        this.reload();
      } else {
        this.items.update((items) => items.map(covered));
      }
    });
    // Not a template listener: that would check the whole editor with every bit scrolled.
    afterRenderEffect((onCleanup) => {
      const list = this.list().nativeElement;
      let frame = 0;
      const scrolled = () => {
        frame ||= requestAnimationFrame(() => {
          frame = 0;
          this.scrolled(list);
        });
      };
      list.addEventListener('scroll', scrolled, { passive: true });
      onCleanup(() => {
        list.removeEventListener('scroll', scrolled);
        cancelAnimationFrame(frame);
      });
    });
    afterRenderEffect(() => {
      this.items();
      untracked(() => this.updateCurrentMonth(this.list().nativeElement));
    });
  }

  setFilter(change: Partial<MediaFilter>): void {
    this.filter.update((f) => ({ ...f, ...change }));
    this.reload();
  }

  setType(type: string): void {
    this.setFilter({ type: (type as MediaType) || undefined });
  }

  /** The list from its top, and the slider to go with it. */
  private reload(): void {
    this.loadTimeline();
    this.load(null);
  }

  load(cursor: string | null): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.mediaService
      .getPage({ ...this.filter(), ...this.range() }, cursor)
      .subscribe({
        next: (page) => {
          const ready = page.items.filter((i) => i.status === 'READY');
          this.items.update((items) => (cursor ? [...items, ...ready] : ready));
          this.nextCursor.set(page.nextCursor);
          this.loading.set(false);
          if (!cursor) {
            this.list().nativeElement.scrollTop = 0;
          }
        },
        error: (err) => {
          this.error.set(apiErrorMessage(err, 'Failed to load the library.'));
          this.loading.set(false);
        },
      });
  }

  // ---- Time ----

  private loadTimeline(): void {
    this.timelineRequest?.unsubscribe();
    this.timelineRequest = this.mediaService.getTimeline(this.filter()).subscribe({
      next: (months) => this.months.set(months),
      error: () => {}, // the slider keeps what it has; the list reports its own errors
    });
  }

  /** Lists from that month back; a period it isn't in is over then. */
  jumpTo({ month }: TimelineMonth): void {
    const { from, to } = this.period() ?? {};
    if ((from && month < from.slice(0, 7)) || (to && month > to.slice(0, 7))) {
      this.period.set(null);
    }
    this.start.set(month === this.months()[0]?.month ? null : month);
    this.load(null);
  }

  showPeriod(period: Period | null): void {
    this.period.set(period);
    this.start.set(null);
    this.load(null);
  }

  private scrolled(list: HTMLElement): void {
    this.updateCurrentMonth(list);
    if (list.scrollHeight - list.scrollTop - list.clientHeight < LOAD_AHEAD_PX) {
      this.loadMore();
    }
  }

  /** What follows the listed items, unless that is coming already or has just failed. */
  loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor && !this.loading() && !this.error()) {
      this.load(cursor);
    }
  }

  private updateCurrentMonth(list: HTMLElement): void {
    const cells = Array.from(list.querySelectorAll<HTMLElement>('.cell'));
    const top = list.getBoundingClientRect().top;
    const first = cells.findIndex((cell) => cell.getBoundingClientRect().bottom > top);
    const item = this.items()[Math.max(0, first)];
    this.currentMonth.set(item ? toIsoDate(new Date(item.takenAt)).slice(0, 7) : null);
  }

  // ---- Choosing ----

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
    return item.locked
      ? `Sensitive, locked ${item.type === 'VIDEO' ? 'video' : 'photo'}: unlock`
      : `Add ${this.name(item)}` +
          (this.store.placed().has(item.id) ? ', already in the album' : '');
  }

  name(item: MediaSummary): string {
    const what = item.type === 'VIDEO' ? 'video' : 'photo';
    return `${what}${item.title ? ` ${item.title}` : ''}, ${item.takenAt.slice(0, 10)}`;
  }
}
