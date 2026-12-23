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
import { TimelineMonth } from '../../models/media.model';
import { formatMonth } from '../../shared/format';

/** Where a month sits on the rail (px from its top) and whether it gets a year label or a dot. */
interface Mark {
  month: TimelineMonth;
  y: number;
  year: string | null;
  dot: boolean;
}

/** Space a year label needs, and a dot, so neither crowds the one above it. */
const LABEL_GAP = 18;
const DOT_GAP = 7;

/**
 * A rail beside the library for scrubbing through time, like a photo app's: years down the side, a dot per
 * month, a bubble with the month under the pointer, and a marker where the list is. Dragging or clicking jumps
 * there when released; arrow keys move a month (Page Up/Down a year). Months take space in proportion to how
 * many items they hold, with a floor so quiet years stay reachable.
 */
@Component({
  selector: 'app-timeline-scrubber',
  templateUrl: './timeline-scrubber.component.html',
  styleUrl: './timeline-scrubber.component.css',
})
export class TimelineScrubberComponent {
  private readonly destroyRef = inject(DestroyRef);

  /** Newest first, as /media/timeline returns them. */
  readonly months = input.required<TimelineMonth[]>();
  /** The month (yyyy-MM) at the top of the list, for the position marker. */
  readonly current = input<string | null>(null);
  readonly picked = output<TimelineMonth>();

  private readonly rail = viewChild.required<ElementRef<HTMLElement>>('rail');
  readonly height = signal(0);
  /** The month under the pointer (or chosen with the keyboard), with the bubble. */
  readonly hover = signal<Mark | null>(null);
  readonly dragging = signal(false);
  readonly formatMonth = formatMonth;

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

  constructor() {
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
    this.dragging.set(true);
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.hover.set(this.markAt(event.clientY));
    event.preventDefault();
  }

  onPointerMove(event: PointerEvent): void {
    this.hover.set(this.markAt(event.clientY));
  }

  onPointerUp(event: PointerEvent): void {
    if (!this.dragging()) {
      return;
    }
    this.dragging.set(false);
    const mark = this.markAt(event.clientY);
    if (mark) {
      this.picked.emit(mark.month);
    }
    if (event.pointerType !== 'mouse') {
      this.hover.set(null);
    }
  }

  onPointerLeave(): void {
    if (!this.dragging()) {
      this.hover.set(null);
    }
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
      this.picked.emit(from.month);
      event.preventDefault();
      return;
    } else if (event.key === 'Escape') {
      this.hover.set(null);
      return;
    } else {
      return;
    }
    event.preventDefault();
    this.hover.set(marks[Math.min(marks.length - 1, Math.max(0, next < 0 ? index : next))]);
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
  private markAt(clientY: number): Mark | null {
    const marks = this.marks();
    if (!marks.length) {
      return null;
    }
    const y = clientY - this.rail().nativeElement.getBoundingClientRect().top;
    let found = marks[0];
    for (const mark of marks) {
      if (mark.y <= y) {
        found = mark;
      } else {
        break;
      }
    }
    return found;
  }
}
