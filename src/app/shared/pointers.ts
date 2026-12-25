/** How the fingers (or the mouse) on something moved: their middle by (dx, dy) to (x, y), and apart by `factor`. */
export interface PointerStep {
  dx: number;
  dy: number;
  factor: number;
  x: number;
  y: number;
}

/** Follows pressed pointers, so that one drags and two pinch. In client pixels. */
export class PointerTracker {
  private readonly points = new Map<number, { x: number; y: number }>();

  get count(): number {
    return this.points.size;
  }

  down(event: PointerEvent): void {
    this.points.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  /** Null for a pointer that isn't pressed. */
  move(event: PointerEvent): PointerStep | null {
    if (!this.points.has(event.pointerId)) {
      return null;
    }
    const before = this.shape();
    this.down(event);
    const after = this.shape();
    return {
      dx: after.x - before.x,
      dy: after.y - before.y,
      factor: before.spread && after.spread ? after.spread / before.spread : 1,
      x: after.x,
      y: after.y,
    };
  }

  /** Also for pointers the browser took away. False if it wasn't pressed. */
  up(event: PointerEvent): boolean {
    return this.points.delete(event.pointerId);
  }

  clear(): void {
    this.points.clear();
  }

  /** The middle of all pointers, and how far they are from it. */
  private shape(): { x: number; y: number; spread: number } {
    const all = [...this.points.values()];
    const x = all.reduce((sum, p) => sum + p.x, 0) / all.length;
    const y = all.reduce((sum, p) => sum + p.y, 0) / all.length;
    const spread = all.reduce((sum, p) => sum + Math.hypot(p.x - x, p.y - y), 0) / all.length;
    return { x, y, spread };
  }
}

const LINE_PX = 16;

/** How much one turn of the wheel (or a trackpad pinch, which browsers report as a wheel with Ctrl) enlarges. */
export function wheelFactor(event: WheelEvent): number {
  const pixels = event.deltaY * (event.deltaMode === 0 ? 1 : LINE_PX);
  return Math.exp(-Math.min(120, Math.max(-120, pixels)) * (event.ctrlKey ? 0.01 : 0.002));
}
