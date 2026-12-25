import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  afterNextRender,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TimelineMonth } from '../../models/media.model';
import { lastDayOfMonth } from '../../shared/dates';
import { formatMonth, formatPeriod } from '../../shared/format';

/** Where a month sits on the rail (px from its top) and whether it gets a year label or a dot. */
interface Mark {
  month: TimelineMonth;
  y: number;
  year: string | null;
  dot: boolean;
}

/** Days, both included (yyyy-MM-dd). Either may be open. */
export interface Period {
  from?: string;
  to?: string;
}

/** A pressed pointer: undecided, moving to a month, or marking a period from the month at `anchor`. */
interface Press {
  y: number;
  mouse: boolean;
  mode: 'undecided' | 'scrub' | 'period';
  anchor: number;
}

/** A press that moves less than this is a click. */
const DRAG_PX = 6;
/** How close to the marked period's edge a press takes hold of it. */
const EDGE_PX = 7;
/** Touch: holding still this long starts marking a period; moving earlier scrubs. */
const HOLD_MS = 350;
/** Space a year label needs, and a dot, so neither crowds the one above it. */
const LABEL_GAP = 18;
const DOT_GAP = 7;

/**
 * A rail beside the library for scrubbing through time, like a photo app's: years down the side, a dot per
 * month, a bubble with the month under the pointer, and a marker where the list is.
 *
 * A click jumps to a month. Dragging marks a period (on touch after holding still; dragging at once scrubs to a month),
 * whose edges can be dragged afterwards. Arrow keys move a month (Page Up/Down a year), with Shift they mark a period,
 * Enter jumps or applies it. Months take space in proportion to how many items they hold, with a floor so quiet years
 * stay reachable.
 */
@Component({
  selector: 'app-timeline-scrubber',
  imports: [DecimalPipe],
  templateUrl: './timeline-scrubber.component.html',
  styleUrl: './timeline-scrubber.component.css',
})
export class TimelineScrubberComponent {
  private readonly destroyRef = inject(DestroyRef);

  /** Newest first, as /media/timeline returns them. */
  readonly months = input.required<TimelineMonth[]>();
  /** The month (yyyy-MM) at the top of the list, for the position marker. */
  readonly current = input<string | null>(null);
  /** The period the list is limited to, shown as a band. */
  readonly period = input<Period | null>(null);
  readonly picked = output<TimelineMonth>();
  readonly periodPicked = output<Required<Period>>();

  private readonly rail = viewChild.required<ElementRef<HTMLElement>>('rail');
  readonly height = signal(0);
  /** The month under the pointer (or chosen with the keyboard), with the bubble. */
  readonly hover = signal<Mark | null>(null);
  readonly dragging = signal(false);
  /** The period being marked, by the months (indexes) it was started and is now at. */
  readonly marking = signal<{ anchor: number; end: number } | null>(null);
  /** The pointer is on an edge of the period, which can be dragged. */
  readonly onEdge = signal(false);
  private press: Press | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;

  readonly marks = computed<Mark[]>(() => {
    const months = this.months();
    const height = this.height();
    if (!months.length || !height) {
      return [];
    }
    const total = months.reduce((sum, m) => sum + m.count, 0) || 1;
    // 70% by items, 30% evenly: busy months get room, quiet years don't collapse into one point.
    const weights = months.map((m) => 0.7 * (m.count / total) + 0.3 / months.length);
    const marks: Mark[] = [];
    let before = 0;
    let lastLabel = -Infinity;
    let lastDot = -Infinity;
    months.forEach((month, i) => {
      const y = before * height;
      before += weights[i];
      const year = month.month.slice(0, 4);
      const firstOfYear = i === 0 || months[i - 1].month.slice(0, 4) !== year;
      const label = firstOfYear && y - lastLabel >= LABEL_GAP;
      const dot = !label && y - lastDot >= DOT_GAP && y - lastLabel >= DOT_GAP;
      if (label) {
        lastLabel = y;
      }
      if (dot) {
        lastDot = y;
      }
      marks.push({ month, y, year: label ? year : null, dot });
    });
    return marks;
  });

  readonly currentMark = computed(() => {
    const current = this.current();
    return current ? (this.marks().find((m) => m.month.month <= current) ?? null) : null;
  });

  /** Newest and oldest month (indexes) of the period being marked or, else, of the list's. */
  private readonly span = computed(() => {
    const marking = this.marking();
    if (marking) {
      const { anchor, end } = marking;
      return { newest: Math.min(anchor, end), oldest: Math.max(anchor, end) };
    }
    const { from, to } = this.period() ?? {};
    if (!from && !to) {
      return null;
    }
    const inside = this.marks().flatMap(({ month: { month } }, i) =>
      (!from || month >= from.slice(0, 7)) && (!to || month <= to.slice(0, 7)) ? [i] : [],
    );
    return inside.length ? { newest: inside[0], oldest: inside[inside.length - 1] } : null;
  });

  readonly band = computed(() => {
    const span = this.span();
    const marks = this.marks();
    if (!span || !marks[span.oldest]) {
      return null;
    }
    const top = marks[span.newest].y;
    return { top, height: (marks[span.oldest + 1]?.y ?? this.height()) - top };
  });

  /** What the bubble says about the period being marked. */
  readonly markingText = computed(() => {
    const span = this.marking() && this.span();
    if (!span) {
      return null;
    }
    const { from, to } = this.daysOf(span);
    const months = this.months().slice(span.newest, span.oldest + 1);
    return { label: formatPeriod(from, to), count: months.reduce((sum, m) => sum + m.count, 0) };
  });

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.holdTimer));
    afterNextRender(() => {
      const el = this.rail().nativeElement;
      this.height.set(el.clientHeight);
      if (typeof ResizeObserver !== 'undefined') {
        const resized = new ResizeObserver(() => this.height.set(el.clientHeight));
        resized.observe(el);
        this.destroyRef.onDestroy(() => resized.disconnect());
      }
    });
  }

  label(mark: Mark): string {
    return `${formatMonth(mark.month.month)} ${mark.month.month.slice(0, 4)}`;
  }

  onPointerDown(event: PointerEvent): void {
    const index = this.indexAt(event.clientY);
    if (event.button !== 0 || index === null) {
      return;
    }
    this.dragging.set(true);
    const rail = event.currentTarget as HTMLElement;
    rail.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    rail.focus({ preventScroll: true }); // so Escape can cancel
    this.hover.set(this.marks()[index]);
    const press: Press = {
      y: event.clientY,
      mouse: event.pointerType !== 'touch',
      mode: 'undecided',
      anchor: index,
    };
    this.press = press;
    const span = this.span();
    const edge = this.edgeAt(event.clientY);
    if (span && edge) {
      this.mark(edge === 'newest' ? span.oldest : span.newest, span[edge]);
    } else if (!press.mouse) {
      this.holdTimer = setTimeout(() => {
        navigator.vibrate?.(10);
        this.mark(index, index);
      }, HOLD_MS);
    }
  }

  onPointerMove(event: PointerEvent): void {
    const index = this.indexAt(event.clientY);
    if (index === null) {
      return;
    }
    this.hover.set(this.marks()[index]);
    const press = this.press;
    if (!press) {
      this.onEdge.set(!!this.edgeAt(event.clientY));
      return;
    }
    if (press.mode === 'undecided' && Math.abs(event.clientY - press.y) >= DRAG_PX) {
      clearTimeout(this.holdTimer);
      if (press.mouse) {
        this.mark(press.anchor, index);
      } else {
        press.mode = 'scrub';
      }
    } else if (press.mode === 'period') {
      this.mark(press.anchor, index);
    }
  }

  onPointerUp(event: PointerEvent): void {
    const press = this.press;
    if (!press) {
      return;
    }
    const index = this.indexAt(event.clientY);
    if (press.mode === 'period') {
      this.applyPeriod();
    } else if (index !== null) {
      this.picked.emit(this.marks()[index].month);
    }
    this.release();
    if (event.pointerType === 'mouse' && index !== null) {
      this.hover.set(this.marks()[index]); // still under the mouse
    }
  }

  onPointerLeave(): void {
    if (!this.press) {
      this.hover.set(null);
      this.onEdge.set(false);
    }
  }

  /** Ends any pressing and marking, without choosing anything. */
  release(): void {
    clearTimeout(this.holdTimer);
    this.press = null;
    this.dragging.set(false);
    this.marking.set(null);
    this.hover.set(null);
  }

  private mark(anchor: number, end: number): void {
    if (this.press) {
      this.press.mode = 'period';
      this.press.anchor = anchor;
    }
    this.marking.set({ anchor, end });
  }

  private applyPeriod(): void {
    const span = this.span();
    if (this.marking() && span) {
      this.periodPicked.emit(this.daysOf(span));
    }
  }

  /** From the first day of the oldest month to the last day of the newest. */
  private daysOf(span: { newest: number; oldest: number }): Required<Period> {
    const months = this.months();
    return {
      from: `${months[span.oldest].month}-01`,
      to: lastDayOfMonth(months[span.newest].month),
    };
  }

  private edgeAt(clientY: number): 'newest' | 'oldest' | null {
    const band = this.band();
    if (!band) {
      return null;
    }
    const y = clientY - this.rail().nativeElement.getBoundingClientRect().top;
    const [top, bottom] = [Math.abs(y - band.top), Math.abs(y - band.top - band.height)];
    return Math.min(top, bottom) > EDGE_PX ? null : top < bottom ? 'newest' : 'oldest';
  }

  onKey(event: KeyboardEvent): void {
    const marks = this.marks();
    if (!marks.length) {
      return;
    }
    const from = this.hover() ?? this.currentMark() ?? marks[0];
    const index = marks.indexOf(from);
    let next = index;
    if (event.key === 'ArrowDown') {
      next = index + 1;
    } else if (event.key === 'ArrowUp') {
      next = index - 1;
    } else if (event.key === 'PageDown' || event.key === 'PageUp') {
      next = this.yearStart(marks, index, event.key === 'PageDown' ? 1 : -1);
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = marks.length - 1;
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (this.marking()) {
        this.applyPeriod();
        this.release();
        this.hover.set(from);
      } else {
        this.picked.emit(from.month);
      }
      return;
    } else if (event.key === 'Escape') {
      this.release();
      return;
    } else {
      return;
    }
    event.preventDefault();
    const to = Math.min(marks.length - 1, Math.max(0, next < 0 ? index : next));
    this.hover.set(marks[to]);
    this.marking.set(event.shiftKey ? { anchor: this.marking()?.anchor ?? index, end: to } : null);
  }

  /** The newest month of the next older (1) or newer (-1) year than the month at `index`. */
  private yearStart(marks: Mark[], index: number, direction: 1 | -1): number {
    const yearOf = (i: number) => marks[i].month.month.slice(0, 4);
    const year = yearOf(index);
    let i = index;
    while (i >= 0 && i < marks.length && yearOf(i) === year) {
      i += direction;
    }
    if (i < 0 || i >= marks.length) {
      return direction === 1 ? index : 0;
    }
    const target = yearOf(i);
    return marks.findIndex((m) => m.month.month.slice(0, 4) === target);
  }

  /** The newest month at or above the pointer. */
  private indexAt(clientY: number): number | null {
    const y = clientY - this.rail().nativeElement.getBoundingClientRect().top;
    const older = this.marks().findIndex((mark) => mark.y > y);
    const last = this.marks().length - 1;
    return last < 0 ? null : Math.max(0, older < 0 ? last : older - 1);
  }
}
