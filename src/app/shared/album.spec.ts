import { StickerElement } from '../models/album.model';
import {
  angleTo,
  CENTRED,
  croppedPicture,
  fit,
  frameOpening,
  move,
  recrop,
  resize,
  resizeCursor,
  restack,
  snapAngle,
  turnedBack,
} from './album-geometry';
import { EFFECTS, FRAMES, PATTERNS, themeById, THEMES, TRANSITIONS } from './album-themes';
import { isLight, particles } from './album-effects';
import { frequency, readTune, TUNES } from './album-tunes';

const BOX = { x: 100, y: 100, width: 200, height: 100, rotation: 0 };

/** Where a corner (-1/1) of a turned box is on the page. */
function corner(box: typeof BOX, sx: number, sy: number): [number, number] {
  const a = (box.rotation * Math.PI) / 180;
  const [dx, dy] = [(sx * box.width) / 2, (sy * box.height) / 2];
  return [
    box.x + box.width / 2 + dx * Math.cos(a) - dy * Math.sin(a),
    box.y + box.height / 2 + dx * Math.sin(a) + dy * Math.cos(a),
  ];
}

describe('album geometry', () => {
  it('sizes from a corner in proportion and from a side freely', () => {
    expect(resize(BOX, { sx: 1, sy: 1 }, 200, 100)).toEqual({ ...BOX, width: 400, height: 200 });
    expect(resize(BOX, { sx: -1, sy: 0 }, 50, 80)).toEqual({ ...BOX, x: 150, width: 150 });
  });

  it('keeps the opposite corner in place, turned or not', () => {
    for (const rotation of [0, 30, 90, -135]) {
      const box = { ...BOX, rotation };
      const before = corner(box, -1, -1);
      const after = corner(resize(box, { sx: 1, sy: 1 }, 37, 21), -1, -1);
      expect(Math.abs(after[0] - before[0])).toBeLessThan(0.2);
      expect(Math.abs(after[1] - before[1])).toBeLessThan(0.2);
    }
  });

  it('never gets too small, and text grows with its corners', () => {
    const tiny = resize(BOX, { sx: 1, sy: 1 }, -5000, -5000);
    expect([tiny.width, tiny.height]).toEqual([60, 30]);
    expect(resize({ ...BOX, fontSize: 40 }, { sx: 1, sy: 1 }, 200, 100).fontSize).toBe(80);
    expect(resize({ ...BOX, fontSize: 40 }, { sx: 1, sy: 0 }, 200, 0).fontSize).toBe(40);
  });

  it('keeps the centre on the page', () => {
    expect(move(BOX, -9999, 9999)).toEqual({ ...BOX, x: -100, y: 850 });
  });

  it('turns towards the pointer and straightens nearly straight angles', () => {
    expect(angleTo(BOX, 200, 0)).toBeCloseTo(0);
    expect(angleTo(BOX, 900, 150)).toBeCloseTo(90);
    expect(snapAngle(43)).toBe(45);
    expect(snapAngle(39)).toBe(39);
    expect(snapAngle(39, true)).toBe(45);
    expect(snapAngle(350)).toBe(-10);
  });

  it('points the resize arrows along the edge, turned or not', () => {
    expect(resizeCursor({ sx: 1, sy: 0 }, 0)).toBe('ew-resize');
    expect(resizeCursor({ sx: 0, sy: -1 }, 0)).toBe('ns-resize');
    expect(resizeCursor({ sx: 1, sy: 1 }, 0)).toBe('nwse-resize');
    expect(resizeCursor({ sx: 1, sy: -1 }, 0)).toBe('nesw-resize');
    expect(resizeCursor({ sx: 1, sy: 0 }, 90)).toBe('ns-resize');
    expect(resizeCursor({ sx: -1, sy: 0 }, -45)).toBe('nesw-resize');
  });

  it('fits pictures of any shape and restacks', () => {
    expect(fit(4000, 3000, 400)).toEqual({ width: 400, height: 300 });
    expect(fit(3000, 4000, 400)).toEqual({ width: 300, height: 400 });
    expect(fit(null, null, 400)).toEqual({ width: 400, height: 300 });
    const all = ['a', 'b', 'c'].map((id): StickerElement => ({
      ...BOX,
      id,
      kind: 'STICKER',
      sticker: 'classic/star',
    }));
    const order = (to: 'front' | 'back' | 'up' | 'down', id: string) =>
      restack(all, id, to)
        .map((e) => e.id)
        .join('');
    expect(order('front', 'a')).toBe('bca');
    expect(order('back', 'c')).toBe('cab');
    expect(order('up', 'a')).toBe('bac');
    expect(order('down', 'a')).toBe('abc');
  });
});

describe('a photo in its frame', () => {
  // Twice as wide as the opening is high: 200 of its 400 units stick out to the sides.
  const opening = frameOpening(240, 240, { style: 'simple', color: '#ffffff', width: 20 });

  it('sees the opening the frame leaves', () => {
    expect(opening).toEqual({ x: 20, y: 20, width: 200, height: 200 });
    const instant = { style: 'polaroid', color: '#ffffff', width: 20 };
    expect(frameOpening(240, 312, instant)).toEqual({ x: 20, y: 20, width: 200, height: 220 });
    expect(frameOpening(240, 100, null)).toEqual({ x: 0, y: 0, width: 240, height: 100 });
  });

  it('is centred and fills the frame at first', () => {
    const whole = { x: -100, y: -0, width: 400, height: 200 };
    expect(croppedPicture(null, opening, 2)).toEqual(whole);
  });

  it('moves with the pointer until its edge', () => {
    expect(recrop(null, opening, 2, { dx: 50, dy: 30 })).toEqual({ x: 0.25, y: 0.5, zoom: 1 });
    expect(recrop(null, opening, 2, { dx: -999 })).toEqual({ x: 1, y: 0.5, zoom: 1 });
  });

  it('zooms around a point, which stays where it is', () => {
    const at = { x: 40, y: 150 };
    const before = { x: 0.3, y: 0.6, zoom: 1.5 };
    const after = recrop(before, opening, 2, { factor: 1.4, at });
    expect(after.zoom).toBeCloseTo(2.1);
    const spot = (crop: typeof before) => {
      const p = croppedPicture(crop, opening, 2);
      return [(at.x - p.x) / p.width, (at.y - p.y) / p.height];
    };
    expect(spot(after)[0]).toBeCloseTo(spot(before)[0], 3);
    expect(spot(after)[1]).toBeCloseTo(spot(before)[1], 3);
  });

  it('never shows less than fills the frame, nor more than five times that', () => {
    expect(recrop({ x: 1, y: 1, zoom: 2 }, opening, 2, { factor: 0.1 }).zoom).toBe(1);
    expect(recrop(CENTRED, opening, 2, { factor: 99 })).toEqual({ ...CENTRED, zoom: 5 });
  });

  it('follows the pointer in a turned frame too', () => {
    const seen = turnedBack(0, 10, 90);
    expect(seen.x).toBeCloseTo(10);
    expect(seen.y).toBeCloseTo(0);
  });
});

describe('album themes', () => {
  it('have a file for every sticker and pattern, and names and colours the server accepts', async () => {
    // Tests run in Node, but the project has no types for it.
    const node = 'node:fs';
    const { existsSync } = await import(/* @vite-ignore */ node);
    for (const theme of THEMES) {
      for (const { id } of theme.stickers) {
        expect(existsSync(`public/album/stickers/${theme.id}/${id}.svg`), id).toBe(true);
      }
      for (const color of [
        ...theme.colors,
        theme.page.color,
        theme.frame.color,
        theme.text.color,
      ]) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/);
      }
      expect(FRAMES.map((f) => f.id)).toEqual(expect.arrayContaining(theme.frames));
      expect(PATTERNS.map((p) => p.id)).toEqual(expect.arrayContaining(theme.patterns));
    }
    for (const { id } of PATTERNS) {
      expect(existsSync(`public/album/patterns/${id}.svg`), id).toBe(true);
    }
    for (const { id } of TRANSITIONS) {
      expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
    }
    expect(themeById('from-the-future').id).toBe('classic');
  });
});

describe('album effects', () => {
  it('have pieces for every choice, the same each time, and fewer in thumbnails', () => {
    for (const { id } of EFFECTS) {
      expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
      const pieces = particles(id, '#0b5d3b');
      expect(pieces.length).toBeGreaterThan(16);
      expect(particles(id, '#0b5d3b')).toEqual(pieces);
      expect(particles(id, '#0b5d3b', true)).toHaveLength(16);
    }
    for (const theme of THEMES) {
      expect(EFFECTS.map((e) => e.id)).toEqual(expect.arrayContaining(theme.effects));
    }
    expect(particles('from-the-future', '#0b5d3b')).toEqual([]);
  });

  it('show on light pages too', () => {
    expect(isLight('#fff8f1')).toBe(true);
    expect(isLight('#0b5d3b')).toBe(false);
    expect(particles('snow', '#0b5d3b')[0]['--color']).toBe('#ffffff');
    expect(particles('snow', '#ffffff')[0]['--color']).not.toBe('#ffffff');
  });
});

describe('album tunes', () => {
  it('are complete: every bar has its beats and a chord', () => {
    for (const tune of TUNES) {
      const { melody, chords, beats } = readTune(tune); // throws if a bar doesn't add up
      expect(melody.length).toBeGreaterThan(20);
      expect(chords.length).toBe((beats / tune.beatsPerBar) * 3);
    }
  });

  it('are in tune', () => {
    expect(frequency('A4')).toBeCloseTo(440);
    expect(frequency('C5')).toBeCloseTo(523.25, 1);
    expect(frequency('F#4')).toBeCloseTo(369.99, 1);
  });
});
