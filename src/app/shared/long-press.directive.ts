import { DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';

/** Holding this long is a long press (phones open their own menu at about the same time). */
const HOLD_MS = 450;
/** Moving further than this is scrolling or dragging. */
const MOVE_PX = 10;
/** The click that ends a long press comes within this time of letting go, if at all. */
const CLICK_MS = 400;

/**
 * Emits when the element is held down, with a finger, pen or the main mouse button. The click of letting go is
 * swallowed, wherever it lands (the page may have changed under the finger), and so is the phone's own menu.
 * Everything else (taps, scrolling, right click) is left alone.
 * Listens natively: these events would otherwise check the whole page for changes.
 */
@Directive({ selector: '[appLongPress]' })
export class LongPressDirective {
  /** False leaves the element alone. */
  readonly enabled = input(true, { alias: 'appLongPress' });
  readonly longPress = output<void>();

  private timer: ReturnType<typeof setTimeout> | undefined;
  private start: { x: number; y: number; touch: boolean } | null = null;
  private fired = false;
  private clickTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    element.addEventListener('pointerdown', (e) => this.down(e));
    element.addEventListener('contextmenu', (e) => this.menu(e));
    inject(DestroyRef).onDestroy(() => {
      this.end();
      this.allowClicks();
    });
  }

  private down(event: PointerEvent): void {
    this.end();
    if (!this.enabled() || !event.isPrimary || event.button !== 0) {
      return;
    }
    this.start = { x: event.clientX, y: event.clientY, touch: event.pointerType !== 'mouse' };
    this.timer = setTimeout(() => this.fire(), HOLD_MS);
    window.addEventListener('pointermove', this.move, { passive: true });
    window.addEventListener('pointerup', this.end);
    window.addEventListener('pointercancel', this.end); // the browser took over, to scroll
  }

  private readonly move = (event: PointerEvent): void => {
    if (
      this.start &&
      Math.hypot(event.clientX - this.start.x, event.clientY - this.start.y) > MOVE_PX
    ) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  };

  private fire(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.fired = true;
    window.addEventListener('click', this.swallow, { capture: true });
    window.addEventListener('pointerdown', this.allowClicks, { capture: true });
    this.longPress.emit();
  }

  private readonly end = (): void => {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.start = null;
    if (this.fired) {
      this.fired = false;
      this.clickTimer = setTimeout(this.allowClicks, CLICK_MS);
    }
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.end);
    window.removeEventListener('pointercancel', this.end);
  };

  /** Phones ask for their menu (save image, …) on a long press; the mouse's right click keeps it. */
  private menu(event: Event): void {
    if (!this.start?.touch) {
      return;
    }
    event.preventDefault();
    if (this.timer !== undefined) {
      this.fire(); // this phone's long press is shorter than ours
    }
  }

  private readonly swallow = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    this.allowClicks();
  };

  private readonly allowClicks = (): void => {
    clearTimeout(this.clickTimer);
    window.removeEventListener('click', this.swallow, { capture: true });
    window.removeEventListener('pointerdown', this.allowClicks, { capture: true });
  };
}
