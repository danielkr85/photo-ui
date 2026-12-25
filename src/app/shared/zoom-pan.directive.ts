import {
  booleanAttribute,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { PointerTracker, wheelFactor } from './pointers';

const MAX_ZOOM = 5;
/** What a double tap and the button zoom to. */
const STEP_ZOOM = 2.5;
const KEY_FACTOR = 1.4;
/** Pixels a pointer has to travel before a press becomes a drag. */
const DRAG_PX = 5;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_PX = 30;
const EASE_MS = 350;
const WHEEL_EASE_MS = 140;

/**
 * Lets the user zoom into what lies centred in this element (the descendant marked `data-zoom`): with the wheel or a
 * pinch around the pointer, by double-clicking or double-tapping, and with {@link toggle} and {@link zoomBy} for buttons
 * and keys. Zoomed in, dragging moves around. `[appZoomPan]="false"` turns it off and `zoomPanKey` starts over when it
 * changes. Styles: `.zoom-pan` in styles.css.
 *
 * It listens by itself instead of with host listeners, and writes the transform directly: following a pointer must not
 * render the page again with every move.
 */
@Directive({
  selector: '[appZoomPan]',
  exportAs: 'zoomPan',
  host: { '[class.zoom-pan]': 'enabled()', '[class.zoomed]': 'zoomed()' },
})
export class ZoomPanDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly enabled = input(true, { alias: 'appZoomPan', transform: booleanAttribute });
  readonly key = input<unknown>(null, { alias: 'zoomPanKey' });
  readonly zoomed = signal(false);

  /** Enlarged this many times, its middle moved (x, y) pixels away from this element's. */
  private scale = 1;
  private x = 0;
  private y = 0;

  private readonly pointers = new PointerTracker();
  private travelled = 0;
  private dragging = false;
  private pinched = false;
  private lastTap = { at: 0, x: 0, y: 0 };

  constructor() {
    effect((onCleanup) => {
      if (this.enabled()) {
        const listening = new AbortController();
        const options = { signal: listening.signal };
        const { host } = this;
        host.addEventListener('pointerdown', (e) => this.down(e), options);
        host.addEventListener('pointermove', (e) => this.move(e), options);
        host.addEventListener('pointerup', (e) => this.up(e), options);
        host.addEventListener('pointercancel', (e) => this.up(e), options);
        host.addEventListener('wheel', (e) => this.wheel(e), { ...options, passive: false });
        host.addEventListener('click', (e) => this.click(e), { ...options, capture: true });
        onCleanup(() => listening.abort());
      }
    });
    effect(() => {
      this.enabled();
      this.key();
      untracked(() => this.start());
    });
  }

  /** Into the middle, or back to all of it. */
  toggle(): void {
    this.toggleAt(0, 0);
  }

  /** Enlarges around the middle by one step in (1) or out (-1). */
  zoomBy(direction: 1 | -1): void {
    this.zoom(KEY_FACTOR ** direction, 0, 0, EASE_MS);
  }

  reset(): void {
    this.zoom(1 / this.scale, 0, 0, EASE_MS);
  }

  private start(): void {
    this.pointers.clear();
    this.dragging = this.pinched = false;
    [this.scale, this.x, this.y] = [1, 0, 0];
    this.show(0);
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    if (!this.pointers.count) {
      this.travelled = 0;
      this.dragging = this.pinched = false;
    }
    this.pointers.down(event);
    this.pinched ||= this.pointers.count > 1;
  }

  private move(event: PointerEvent): void {
    const step = this.pointers.move(event);
    if (!step) {
      return;
    }
    this.travelled += Math.hypot(step.dx, step.dy);
    if (!this.dragging && (this.pinched || (this.travelled > DRAG_PX && this.zoomed()))) {
      this.dragging = true;
      this.host.classList.add('zoom-dragging');
    }
    if (this.dragging) {
      // Only now: a captured pointer would take the click away from the buttons inside.
      this.host.setPointerCapture?.(event.pointerId);
      const { x, y } = this.fromMiddle(step);
      this.x += step.dx;
      this.y += step.dy;
      this.zoom(step.factor, x, y, 0);
    }
  }

  private up(event: PointerEvent): void {
    if (!this.pointers.up(event) || this.pointers.count) {
      return;
    }
    this.host.classList.remove('zoom-dragging');
    if (this.dragging) {
      // The click that follows belongs to the drag; later ones don't.
      setTimeout(() => (this.dragging = false));
    } else if (event.type === 'pointerup' && this.travelled <= DRAG_PX) {
      this.tapped(event);
    }
  }

  private tapped(event: PointerEvent): void {
    if ((event.target as Element).closest('button, a, input, video')) {
      return; // has its own meaning for taps
    }
    const { clientX: x, clientY: y } = event;
    const last = this.lastTap;
    const twice =
      event.timeStamp - last.at < DOUBLE_TAP_MS &&
      Math.hypot(x - last.x, y - last.y) < DOUBLE_TAP_PX;
    this.lastTap = twice ? { at: 0, x: 0, y: 0 } : { at: event.timeStamp, x, y };
    if (twice) {
      const at = this.fromMiddle({ x, y });
      this.toggleAt(at.x, at.y);
    }
  }

  private wheel(event: WheelEvent): void {
    event.preventDefault();
    const { x, y } = this.fromMiddle({ x: event.clientX, y: event.clientY });
    this.zoom(wheelFactor(event), x, y, WHEEL_EASE_MS);
  }

  private click(event: Event): void {
    if (this.dragging) {
      event.stopPropagation();
      event.preventDefault();
    }
  }

  private toggleAt(x: number, y: number): void {
    this.zoom(this.zoomed() ? 1 / this.scale : STEP_ZOOM, x, y, EASE_MS);
  }

  /** Enlarges by a factor, keeping what is at (x, y) there as far as the edges allow. */
  private zoom(factor: number, x: number, y: number, ease: number): void {
    const scale = Math.min(MAX_ZOOM, Math.max(1, this.scale * factor));
    const actual = scale / this.scale;
    this.scale = scale < 1.01 ? 1 : scale;
    this.x = x - (x - this.x) * actual;
    this.y = y - (y - this.y) * actual;
    this.show(ease);
  }

  private show(ease: number): void {
    const target = this.host.querySelector<HTMLElement>('[data-zoom]');
    if (target) {
      const limit = (at: number, size: number, room: number) => {
        const most = Math.max(0, (size * this.scale - room) / 2);
        return Math.min(most, Math.max(-most, at));
      };
      this.x = limit(this.x, target.offsetWidth, this.host.clientWidth);
      this.y = limit(this.y, target.offsetHeight, this.host.clientHeight);
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      target.style.transition = ease && !still ? `transform ${ease}ms var(--app-ease)` : '';
      target.style.transform =
        this.scale === 1 ? '' : `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
    }
    this.zoomed.set(this.scale > 1);
  }

  private fromMiddle(point: { x: number; y: number }): { x: number; y: number } {
    const rect = this.host.getBoundingClientRect();
    return {
      x: point.x - rect.left - rect.width / 2,
      y: point.y - rect.top - rect.height / 2,
    };
  }
}
