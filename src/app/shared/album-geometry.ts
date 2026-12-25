import {
  AlbumCrop,
  AlbumElement,
  AlbumFrame,
  MAX_CROP_ZOOM,
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from '../models/album.model';

/** Pure geometry of the album canvas. Angles in degrees, clockwise; lengths in page units. */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** Which edges a handle moves: -1 left/top, 1 right/bottom, 0 neither. Corners have both. */
export interface Handle {
  sx: -1 | 0 | 1;
  sy: -1 | 0 | 1;
}

export const MIN_SIZE = 30;
export const MAX_SIZE = 2400;

const round = (n: number) => Math.round(n * 10) / 10;
const fine = (n: number) => Math.round(n * 1e5) / 1e5;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Moves a box, keeping its centre on the page so it can always be grabbed again. */
export function move<T extends Box>(box: T, dx: number, dy: number): T {
  return placeAt(box, box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
}

/** Puts the box's centre at a point (or the nearest one on the page). */
export function placeAt<T extends Box>(box: T, cx: number, cy: number): T {
  return {
    ...box,
    x: round(clamp(cx, 0, PAGE_WIDTH) - box.width / 2),
    y: round(clamp(cy, 0, PAGE_HEIGHT) - box.height / 2),
  };
}

/**
 * Drags a handle by (dx, dy) on the page; the opposite edge or corner stays where it is, also when the box is
 * turned. Corners keep the proportions, edges change them.
 */
export function resize<T extends Box>(box: T, handle: Handle, dx: number, dy: number): T {
  const angle = (box.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const { x: localX, y: localY } = turnedBack(dx, dy, box.rotation);
  let width = box.width + handle.sx * localX;
  let height = box.height + handle.sy * localY;
  if (handle.sx && handle.sy) {
    const scale =
      (width * box.width + height * box.height) / (box.width * box.width + box.height * box.height);
    const limited = clamp(
      scale,
      MIN_SIZE / Math.min(box.width, box.height),
      MAX_SIZE / Math.max(box.width, box.height),
    );
    width = box.width * limited;
    height = box.height * limited;
  } else {
    width = clamp(width, MIN_SIZE, MAX_SIZE);
    height = clamp(height, MIN_SIZE, MAX_SIZE);
  }
  const shiftX = (handle.sx * (width - box.width)) / 2;
  const shiftY = (handle.sy * (height - box.height)) / 2;
  const cx = box.x + box.width / 2 + shiftX * cos - shiftY * sin;
  const cy = box.y + box.height / 2 + shiftX * sin + shiftY * cos;
  const sized = { ...box, width: round(width), height: round(height) };
  const placed = placeAt(sized, cx, cy);
  // Text grows with its box when a corner is dragged.
  return 'fontSize' in box && handle.sx && handle.sy
    ? {
        ...placed,
        fontSize: round(clamp((box.fontSize as number) * (width / box.width), 8, 300)),
      }
    : placed;
}

/** The mouse pointer for a handle, as the turned box shows it: the arrows follow the edge. */
export function resizeCursor(handle: Handle, rotation: number): string {
  const angle = (Math.atan2(handle.sy, handle.sx) * 180) / Math.PI + rotation;
  const eighth = ((Math.round(angle / 45) % 4) + 4) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][eighth];
}

/** Between -180 and 180. */
export function normalizeAngle(angle: number): number {
  const turned = ((((angle + 180) % 360) + 360) % 360) - 180;
  return turned === -180 ? 180 : round(turned);
}

/** Straightens angles close to a multiple of 45°; with `steps`, always goes in steps of 15°. */
export function snapAngle(angle: number, steps = false): number {
  const step = steps ? 15 : 45;
  const nearest = Math.round(angle / step) * step;
  return normalizeAngle(steps || Math.abs(angle - nearest) <= 3 ? nearest : angle);
}

/** The angle of a point seen from the box's centre; 0 is straight up, where the turning handle sits. */
export function angleTo(box: Box, px: number, py: number): number {
  const dx = px - (box.x + box.width / 2);
  const dy = py - (box.y + box.height / 2);
  return (Math.atan2(dy, dx) * 180) / Math.PI + 90;
}

/** A box of the picture's proportions whose longer side is `edge`. */
export function fit(
  width: number | null,
  height: number | null,
  edge: number,
): { width: number; height: number } {
  const ratio = clamp((width || 4) / (height || 3), 0.25, 4);
  return ratio >= 1
    ? { width: edge, height: round(edge / ratio) }
    : { width: round(edge * ratio), height: edge };
}

/** An instant photo's lower edge is this many times as wide as the others (as in album-page.component.css). */
const POLAROID_FOOT = 3.6;
export const CENTRED: AlbumCrop = { x: 0.5, y: 0.5, zoom: 1 };

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The opening of a photo's frame, from the element's upper left corner. */
export function frameOpening(width: number, height: number, frame: AlbumFrame | null): Area {
  const edge = frame?.width ?? 0;
  const foot = frame?.style === 'polaroid' ? edge * POLAROID_FOOT : edge;
  return {
    x: edge,
    y: edge,
    width: Math.max(1, width - 2 * edge),
    height: Math.max(1, height - edge - foot),
  };
}

/** Where the whole picture lies, seen from the opening's upper left corner. `ratio`: its width by its height. */
export function croppedPicture(crop: AlbumCrop | null, opening: Area, ratio: number): Area {
  const { x, y, zoom } = crop ?? CENTRED;
  const width = Math.max(opening.width, opening.height * ratio) * zoom;
  const height = width / ratio;
  return { x: -x * (width - opening.width), y: -y * (height - opening.height), width, height };
}

/**
 * Moves the picture behind its frame by (dx, dy) and enlarges it around the point `at` of the opening (its middle by
 * default), as far as it still fills the frame.
 */
export function recrop(
  crop: AlbumCrop | null,
  opening: Area,
  ratio: number,
  change: { dx?: number; dy?: number; factor?: number; at?: { x: number; y: number } },
): AlbumCrop {
  const old = croppedPicture(crop, opening, ratio);
  const { zoom: before, x: oldX, y: oldY } = crop ?? CENTRED;
  const zoom = clamp(before * (change.factor ?? 1), 1, MAX_CROP_ZOOM);
  const factor = zoom / before;
  const at = change.at ?? { x: opening.width / 2, y: opening.height / 2 };
  // How far across the part that sticks out; where nothing does, the place makes no difference yet.
  const place = (
    start: number,
    by: number,
    point: number,
    size: number,
    room: number,
    was: number,
  ) => {
    const hidden = size * factor - room;
    const moved = point - (point - start - by) * factor;
    return hidden < 0.01 ? was : clamp(-moved / hidden, 0, 1);
  };
  return {
    x: fine(place(old.x, change.dx ?? 0, at.x, old.width, opening.width, oldX)),
    y: fine(place(old.y, change.dy ?? 0, at.y, old.height, opening.height, oldY)),
    zoom: fine(zoom),
  };
}

/** A movement on the page as something turned by `rotation` degrees sees it. */
export function turnedBack(dx: number, dy: number, rotation: number): { x: number; y: number } {
  const angle = (rotation * Math.PI) / 180;
  return {
    x: dx * Math.cos(angle) + dy * Math.sin(angle),
    y: -dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}

/** Moves an element in the stack; later elements lie on top. */
export function restack(
  elements: AlbumElement[],
  id: string,
  to: 'front' | 'back' | 'up' | 'down',
): AlbumElement[] {
  const from = elements.findIndex((e) => e.id === id);
  if (from < 0) {
    return elements;
  }
  const last = elements.length - 1;
  const target = {
    front: last,
    back: 0,
    up: Math.min(last, from + 1),
    down: Math.max(0, from - 1),
  };
  const next = elements.filter((e) => e.id !== id);
  next.splice(target[to], 0, elements[from]);
  return next;
}
