import { TestBed } from '@angular/core/testing';
import { TimelineMonth } from '../../models/media.model';
import { TimelineScrubberComponent } from './timeline-scrubber.component';

const MONTHS: TimelineMonth[] = [
  { month: '2026-01', count: 300, cursor: '2026-02-01' },
  { month: '2025-12', count: 100, cursor: '2026-01-01' },
  { month: '2025-07', count: 100, cursor: '2025-08-01' },
  { month: '2019-05', count: 10, cursor: '2019-06-01' },
];

describe('TimelineScrubberComponent', () => {
  async function setup(current: string | null = null) {
    TestBed.configureTestingModule({ imports: [TimelineScrubberComponent] });
    const fixture = TestBed.createComponent(TimelineScrubberComponent);
    fixture.componentRef.setInput('months', MONTHS);
    fixture.componentRef.setInput('current', current);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.height.set(500); // jsdom lays nothing out
    await fixture.whenStable();
    const picked = vi.fn();
    component.picked.subscribe(picked);
    const el = fixture.nativeElement as HTMLElement;
    vi.spyOn(el.querySelector('.rail')!, 'getBoundingClientRect').mockReturnValue({
      top: 100,
    } as DOMRect);
    return { fixture, component, el, picked };
  }

  it('spaces months by their items, labels each year once and marks the current month', async () => {
    const { component, el } = await setup('2025-09');
    const ys = component.marks().map((m) => Math.round(m.y));
    expect(ys[0]).toBe(0);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    // The busiest month takes the most room.
    expect(ys[1] - ys[0]).toBeGreaterThan(ys[2] - ys[1]);
    expect([...el.querySelectorAll('.year')].map((y) => y.textContent)).toEqual([
      '2026',
      '2025',
      '2019',
    ]);
    // September 2025 has nothing: the marker sits at the next older month with items.
    expect(component.currentMark()?.month.month).toBe('2025-07');
    expect(el.querySelector('.rail')!.getAttribute('aria-valuetext')).toContain('2025');
  });

  it('shows the month under the pointer and jumps there on release', async () => {
    const { fixture, component, el, picked } = await setup();
    const rail = el.querySelector<HTMLElement>('.rail')!;
    const y = 100 + component.marks()[2].y + 1;
    rail.dispatchEvent(new PointerEvent('pointerdown', { clientY: y, pointerType: 'touch' }));
    rail.dispatchEvent(new PointerEvent('pointermove', { clientY: y }));
    await fixture.whenStable();
    expect(el.querySelector('.bubble')?.textContent).toContain('2025');
    rail.dispatchEvent(new PointerEvent('pointerup', { clientY: y, pointerType: 'touch' }));
    expect(picked).toHaveBeenCalledWith(MONTHS[2]);
    // Moving the mouse over it without pressing only shows the bubble.
    rail.dispatchEvent(new PointerEvent('pointermove', { clientY: 100 }));
    expect(picked).toHaveBeenCalledTimes(1);
  });

  it('moves by month and year with the keyboard, Enter jumps', async () => {
    const { component, el, picked } = await setup('2026-01');
    const rail = el.querySelector<HTMLElement>('.rail')!;
    const key = (k: string) => rail.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    key('ArrowDown');
    expect(component.hover()?.month.month).toBe('2025-12');
    key('PageDown');
    expect(component.hover()?.month.month).toBe('2019-05');
    key('PageUp');
    expect(component.hover()?.month.month).toBe('2025-12');
    key('PageUp');
    expect(component.hover()?.month.month).toBe('2026-01');
    key('Enter');
    expect(picked).toHaveBeenCalledWith(MONTHS[0]);
  });
});
