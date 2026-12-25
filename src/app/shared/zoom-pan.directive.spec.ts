import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ZoomPanDirective } from './zoom-pan.directive';

@Component({
  imports: [ZoomPanDirective],
  template: `
    <div class="area" [appZoomPan]="on()" [zoomPanKey]="page()">
      <div data-zoom><button type="button" (click)="clicks = clicks + 1">Open</button></div>
    </div>
  `,
})
class HostComponent {
  readonly on = signal(true);
  readonly page = signal(1);
  readonly zoom = viewChild.required(ZoomPanDirective);
  clicks = 0;
}

describe('ZoomPanDirective', () => {
  function setup() {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const area = root.querySelector<HTMLElement>('.area')!;
    const target = root.querySelector<HTMLElement>('[data-zoom]')!;
    // As large as its surroundings: 400 by 300.
    area.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 }) as DOMRect;
    for (const [of, width, height] of [
      [area, 'clientWidth', 'clientHeight'],
      [target, 'offsetWidth', 'offsetHeight'],
    ] as const) {
      Object.defineProperty(of, width, { value: 400 });
      Object.defineProperty(of, height, { value: 300 });
    }
    const pointer = (type: string, x: number, y: number, id = 1, on: Element = target) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
      Object.assign(event, { pointerId: id, pointerType: 'touch' });
      on.dispatchEvent(event);
    };
    const wheel = (deltaY: number, x: number, y: number) => {
      const event = new WheelEvent('wheel', { deltaY, clientX: x, clientY: y, cancelable: true });
      area.dispatchEvent(event);
      return event;
    };
    return { fixture, component: fixture.componentInstance, root, area, target, pointer, wheel };
  }

  /** The transform as [x, y, scale]. */
  const shown = (el: HTMLElement) =>
    (el.style.transform.match(/-?[\d.]+/g) ?? [0, 0, 1]).map(Number);

  it('zooms with the wheel around the pointer, and never leaves a gap at the edges', () => {
    const { component, target, wheel } = setup();
    expect(wheel(-100, 400, 300).defaultPrevented).toBe(true);
    const [x, y, scale] = shown(target);
    expect(scale).toBeCloseTo(Math.exp(0.2));
    // The lower right corner was under the pointer and still is.
    expect(x).toBeCloseTo(-200 * (scale - 1));
    expect(y).toBeCloseTo(-150 * (scale - 1));
    expect(component.zoom().zoomed()).toBe(true);
    for (let i = 0; i < 30; i++) wheel(-120, 200, 150);
    expect(shown(target)[2]).toBe(5);
    for (let i = 0; i < 30; i++) wheel(120, 0, 0);
    expect(target.style.transform).toBe('');
    expect(component.zoom().zoomed()).toBe(false);
  });

  it('pinches with two fingers, then drags with one, up to the edge', () => {
    const { target, pointer } = setup();
    pointer('pointerdown', 150, 150, 1);
    pointer('pointerdown', 250, 150, 2);
    pointer('pointermove', 100, 150, 1);
    pointer('pointermove', 300, 150, 2);
    expect(shown(target)).toEqual([0, 0, 2]);
    pointer('pointerup', 300, 150, 2);
    pointer('pointermove', 130, 170, 1);
    expect(shown(target)).toEqual([30, 20, 2]);
    pointer('pointermove', 900, 900, 1);
    expect(shown(target)).toEqual([200, 150, 2]);
    pointer('pointerup', 900, 900, 1);
  });

  it('zooms with a double tap where it was tapped, and back with another', () => {
    const { component, target, pointer } = setup();
    const tap = () => {
      pointer('pointerdown', 300, 150);
      pointer('pointerup', 300, 150);
    };
    tap();
    expect(component.zoom().zoomed()).toBe(false);
    tap();
    expect(shown(target)).toEqual([-150, 0, 2.5]);
    tap();
    tap();
    expect(target.style.transform).toBe('');
  });

  it('keeps the buttons inside working, except at the end of a drag', async () => {
    const { component, root, pointer } = setup();
    const button = root.querySelector('button')!;
    const press = (toX: number) => {
      pointer('pointerdown', 200, 150, 1, button);
      pointer('pointermove', toX, 150, 1, button);
      pointer('pointerup', toX, 150, 1, button);
      button.click();
    };
    press(200);
    expect(component.clicks).toBe(1);
    component.zoom().toggle();
    press(260);
    expect(component.clicks).toBe(1);
    await new Promise((resolve) => setTimeout(resolve));
    button.click();
    expect(component.clicks).toBe(2);
  });

  it('starts over with a new page, and leaves everything alone when off', () => {
    const { fixture, component, area, target, wheel } = setup();
    component.zoom().zoomBy(1);
    expect(shown(target)[2]).toBeCloseTo(1.4);
    component.page.set(2);
    fixture.detectChanges();
    expect(target.style.transform).toBe('');
    component.on.set(false);
    fixture.detectChanges();
    expect(area.classList).not.toContain('zoom-pan');
    expect(wheel(-100, 0, 0).defaultPrevented).toBe(false);
    expect(target.style.transform).toBe('');
  });
});
