import { StickerElement } from '../models/album.model';
import { angleTo, fit, move, resize, resizeCursor, restack, snapAngle } from './album-geometry';
import { FRAMES, PATTERNS, themeById, THEMES, TRANSITIONS } from './album-themes';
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
