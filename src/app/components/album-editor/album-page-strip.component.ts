import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { AlbumPageComponent } from '../album-page/album-page.component';
import { AlbumEditorStore } from './album-editor.store';

/** Pixels the mouse has to travel before a click becomes a drag. */
const DRAG_THRESHOLD = 5;
/** A finger holds a page this long to pick it up; moving earlier scrolls. */
const HOLD_MS = 350;
const TOUCH_SLOP = 10;
/** Dragging this close to an end scrolls on. */
const EDGE_PX = 48;
const MAX_SCROLL_PX = 12;
const SETTLE_MS = 280;

interface Press {
  pointerId: number;
  index: number;
  x: number;
  scrolled: number;
  touch: boolean;
}

/**
 * The album's pages, small: a click shows one, dragging one (or holding it with a finger first) moves it to another
 * place while the others make room.
 */
@Component({
  selector: 'app-album-page-strip',
  imports: [AlbumPageComponent],
  template: `
    <div
      #strip
      class="strip"
      role="group"
      aria-label="Pages"
      [class.sorting]="drag()"
      (pointerdown)="pointerDown($event)"
      (pointermove)="pointerMove($event)"
      (pointerup)="pointerUp($event)"
      (pointercancel)="cancel()"
      (contextmenu)="menu($event)"
    >
      @for (page of store.pages(); track page.id; let i = $index) {
        <button
          type="button"
          class="mini"
          [class.lifted]="drag()?.from === i"
          [style.translate]="shifts()[i] ?? null"
          [attr.data-page]="i"
          [attr.aria-label]="'Page ' + (i + 1)"
          [attr.aria-current]="i === store.pageIndex() ? 'page' : null"
          [title]="store.pages().length > 1 ? 'Drag to move it' : ''"
          (click)="show(i)"
        >
          <app-album-page mode="thumb" [page]="page" [items]="store.items()" />
          <span class="small">{{ numbers()[i] }}</span>
        </button>
      }
      <button type="button" class="mini add" (click)="store.addPage()">
        <span class="plus"><i class="bi bi-plus-lg" aria-hidden="true"></i></span>
        <span class="small">Add page</span>
      </button>
    </div>
    @if (store.pages().length > 1) {
      <p class="hold small text-body-secondary mb-0">Hold a page, then drag it to move it.</p>
    }
  `,
  styleUrl: './album-page-strip.component.css',
  host: { '(document:keydown.escape)': 'cancel()' },
})
export class AlbumPageStripComponent {
  readonly store = inject(AlbumEditorStore);
  private readonly injector = inject(Injector);
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');

  /** The page being dragged: how far (pixels), and where it would go. */
  readonly drag = signal<{ from: number; to: number; by: number; slot: number } | null>(null);
  readonly shifts = computed(() => {
    const d = this.drag();
    return this.store.pages().map((_, i) => {
      if (!d) {
        return null;
      }
      if (i === d.from) {
        return `${d.by}px`;
      }
      const makesRoom = i > d.from && i <= d.to ? -d.slot : i < d.from && i >= d.to ? d.slot : 0;
      return `${makesRoom}px`;
    });
  });
  /** As they would be numbered if it was dropped here. */
  readonly numbers = computed(() => {
    const d = this.drag();
    return this.store.pages().map((_, i) => {
      if (!d) {
        return i + 1;
      }
      return (
        1 +
        (i === d.from
          ? d.to
          : i > d.from && i <= d.to
            ? i - 1
            : i < d.from && i >= d.to
              ? i + 1
              : i)
      );
    });
  });

  private press: Press | null = null;
  private pointerX = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private scroller = 0;
  /** The click that ends a drag. */
  private dropped = false;

  constructor() {
    afterNextRender(() => {
      // Once picked up, the finger moves the page and not the strip. Angular's own listeners can't prevent that.
      this.strip().nativeElement.addEventListener(
        'touchmove',
        (event) => this.drag() && event.preventDefault(),
        { passive: false },
      );
    });
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  show(index: number): void {
    if (!this.dropped) {
      this.store.showPage(index);
    }
    this.dropped = false;
  }

  pointerDown(event: PointerEvent): void {
    this.dropped = false;
    const mini = (event.target as HTMLElement).closest<HTMLElement>('[data-page]');
    if (!mini || event.button !== 0 || this.press || this.store.pages().length < 2) {
      return;
    }
    const touch = event.pointerType === 'touch';
    this.pointerX = event.clientX;
    this.press = {
      pointerId: event.pointerId,
      index: Number(mini.dataset['page']),
      x: event.clientX,
      scrolled: this.strip().nativeElement.scrollLeft,
      touch,
    };
    if (touch) {
      this.timer = setTimeout(() => this.pickUp(), HOLD_MS);
    }
  }

  pointerMove(event: PointerEvent): void {
    const press = this.press;
    if (press?.pointerId !== event.pointerId) {
      return;
    }
    this.pointerX = event.clientX;
    if (this.drag()) {
      this.follow();
      return;
    }
    const moved = Math.abs(event.clientX - press.x);
    if (press.touch && moved > TOUCH_SLOP) {
      this.release(); // scrolling
    } else if (!press.touch && moved > DRAG_THRESHOLD) {
      this.pickUp();
    }
  }

  pointerUp(event: PointerEvent): void {
    if (this.press?.pointerId !== event.pointerId) {
      return;
    }
    const d = this.drag();
    this.release();
    if (d) {
      this.dropped = true;
      this.drop(d);
    }
  }

  /** The browser took the pointer away, or Escape: everything stays where it was. */
  cancel(): void {
    this.release();
    this.drag.set(null);
  }

  /** Phones open their menu on a long press. */
  menu(event: Event): void {
    if (this.press?.touch) {
      event.preventDefault();
    }
  }

  private pickUp(): void {
    const press = this.press!;
    const strip = this.strip().nativeElement;
    const [first, second] = Array.from(strip.querySelectorAll<HTMLElement>('[data-page]'));
    const slot = second.offsetLeft - first.offsetLeft;
    strip.setPointerCapture?.(press.pointerId);
    this.drag.set({ from: press.index, to: press.index, by: 0, slot });
    this.follow();
    this.scroller = requestAnimationFrame(() => this.scrollOn());
  }

  /** The page goes with the pointer, but not beyond the first and last place. */
  private follow(): void {
    const { x, scrolled } = this.press!;
    const moved = this.pointerX - x + this.strip().nativeElement.scrollLeft - scrolled;
    this.drag.update((d) => {
      if (!d) {
        return d;
      }
      const last = this.store.pages().length - 1;
      const by = Math.min((last - d.from) * d.slot, Math.max(-d.from * d.slot, moved));
      return { ...d, by, to: d.from + (d.slot ? Math.round(by / d.slot) : 0) };
    });
  }

  private scrollOn(): void {
    const strip = this.strip().nativeElement;
    const { left, right } = strip.getBoundingClientRect();
    const beyond =
      Math.max(0, this.pointerX - (right - EDGE_PX)) - Math.max(0, left + EDGE_PX - this.pointerX);
    if (beyond) {
      const before = strip.scrollLeft;
      strip.scrollLeft +=
        Math.sign(beyond) * Math.min(MAX_SCROLL_PX, Math.ceil(Math.abs(beyond) / 4));
      if (strip.scrollLeft !== before) {
        this.follow();
      }
    }
    this.scroller = requestAnimationFrame(() => this.scrollOn());
  }

  private release(): void {
    clearTimeout(this.timer);
    cancelAnimationFrame(this.scroller);
    this.press = null;
  }

  /** Changes the order at once; the page glides the rest of the way into its place. */
  private drop(d: { from: number; to: number; by: number; slot: number }): void {
    this.drag.set(null);
    this.store.movePageTo(d.from, d.to);
    afterNextRender(
      () => {
        const page = this.strip().nativeElement.querySelector<HTMLElement>(`[data-page="${d.to}"]`);
        page?.focus({ preventScroll: true }); // moving it in the document lost it
        if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          page?.animate?.(
            [{ translate: `${d.by - (d.to - d.from) * d.slot}px`, zIndex: 1 }, { translate: '0' }],
            { duration: SETTLE_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          );
        }
      },
      { injector: this.injector },
    );
  }
}
