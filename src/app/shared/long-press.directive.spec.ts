import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LongPressDirective } from './long-press.directive';

@Component({
  imports: [LongPressDirective],
  template: `<button
    [appLongPress]="enabled()"
    (longPress)="log.push('long')"
    (click)="log.push('click')"
  >
    x
  </button>`,
})
class HostComponent {
  readonly enabled = signal(true);
  readonly log: string[] = [];
}

describe('LongPressDirective', () => {
  let button: HTMLButtonElement;
  let host: HostComponent;

  beforeEach(() => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    host = fixture.componentInstance;
    button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    vi.useFakeTimers();
  });

  afterEach(() => vi.useRealTimers());

  beforeEach(() => document.body.append(button)); // clicks are swallowed on their way down from the window
  afterEach(() => button.remove());

  function pointer(type: string, init: PointerEventInit = {}) {
    const event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerType: 'touch',
      ...init,
    });
    button.dispatchEvent(event);
  }

  function menu(): boolean {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('emits while held and swallows only the click of letting go', () => {
    for (const pointerType of ['touch', 'mouse']) {
      host.log.length = 0;
      pointer('pointerdown', { pointerType });
      vi.advanceTimersByTime(500);
      expect(host.log).toEqual(['long']);
      pointer('pointerup', { pointerType });
      button.click();
      expect(host.log).toEqual(['long']);
      button.click(); // from the keyboard, say
      expect(host.log).toEqual(['long', 'click']);
    }
  });

  it('forgets about the click when the phone doesn’t send one', () => {
    pointer('pointerdown');
    vi.advanceTimersByTime(500);
    pointer('pointerup');
    vi.advanceTimersByTime(500);
    button.click();
    expect(host.log).toEqual(['long', 'click']);
  });

  it('swallows the click wherever it lands, but never a new press', () => {
    const other = document.createElement('button');
    const clicked = vi.fn();
    other.addEventListener('click', clicked);
    document.body.append(other);
    pointer('pointerdown');
    vi.advanceTimersByTime(500);
    pointer('pointerup');
    other.click(); // moved under the finger meanwhile
    expect(clicked).not.toHaveBeenCalled();

    pointer('pointerdown');
    vi.advanceTimersByTime(500);
    pointer('pointerup');
    other.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    other.click();
    expect(clicked).toHaveBeenCalledTimes(1);
    other.remove();
  });

  it('leaves taps, scrolling, other buttons and disabled elements alone', () => {
    pointer('pointerdown');
    vi.advanceTimersByTime(200);
    pointer('pointerup');
    button.click();
    expect(host.log).toEqual(['click']);

    pointer('pointerdown');
    pointer('pointermove', { clientY: 30 });
    vi.advanceTimersByTime(1000);
    pointer('pointerdown');
    pointer('pointercancel');
    vi.advanceTimersByTime(1000);
    pointer('pointerdown', { pointerType: 'mouse', button: 2 });
    vi.advanceTimersByTime(1000);
    host.enabled.set(false);
    TestBed.tick();
    pointer('pointerdown');
    vi.advanceTimersByTime(1000);
    expect(host.log).toEqual(['click']);
  });

  it('replaces the phone’s own menu, also when that comes first, but not the right-click menu', () => {
    pointer('pointerdown');
    vi.advanceTimersByTime(300);
    expect(menu()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(host.log).toEqual(['long']); // once
    pointer('pointerup');

    pointer('pointerdown', { pointerType: 'mouse', button: 2 });
    expect(menu()).toBe(false);
  });
});
