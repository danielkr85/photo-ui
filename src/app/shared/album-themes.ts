import { AlbumFrame, AlbumPage } from '../models/album.model';

export interface Choice {
  id: string;
  label: string;
}

/**
 * A look for albums. To add one: an entry here, its stickers in public/album/stickers/<id>/, and any new frame or
 * pattern in FRAMES or PATTERNS (with its CSS in album-page.component.css). The server accepts any names.
 */
export interface AlbumTheme extends Choice {
  stickers: Choice[];
  /** Offered first, before those of the other themes. */
  frames: string[];
  patterns: string[];
  effects: string[];
  colors: string[];
  /** For new pages, photos and text. */
  page: AlbumPage['background'];
  frame: AlbumFrame;
  text: { font: string; color: string };
}

export const FRAMES: readonly Choice[] = [
  { id: 'simple', label: 'Plain' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'polaroid', label: 'Instant photo' },
  { id: 'double', label: 'Double line' },
  { id: 'lights', label: 'Fairy lights' },
  { id: 'candy', label: 'Candy cane' },
  { id: 'holly', label: 'Holly' },
  { id: 'snow', label: 'Snowflakes' },
  { id: 'gold', label: 'Shiny' },
];

export const PATTERNS: readonly Choice[] = [
  { id: 'dots', label: 'Dots' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'grid', label: 'Squares' },
  { id: 'snow', label: 'Snow' },
  { id: 'stars', label: 'Stars' },
  { id: 'trees', label: 'Fir trees' },
  { id: 'tartan', label: 'Tartan' },
];

/** What moves over a page's background; the pieces are in album-effects.ts, their movements in album-effect.component.css. */
export const EFFECTS: readonly Choice[] = [
  { id: 'snow', label: 'Falling snow' },
  { id: 'stars', label: 'Shimmering stars' },
  { id: 'lights', label: 'Floating lights' },
  { id: 'confetti', label: 'Confetti' },
  { id: 'petals', label: 'Falling petals' },
  { id: 'leaves', label: 'Autumn leaves' },
];

/** How a page appears when it is turned to; the CSS is in album-book.component.css. */
export const TRANSITIONS: readonly Choice[] = [
  { id: 'turn', label: 'Turn like a book' },
  { id: 'fade', label: 'Fade' },
  { id: 'slide', label: 'Slide' },
  { id: 'flip', label: 'Flip over' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'circle', label: 'Opening circle' },
  { id: 'drop', label: 'Drop away' },
  { id: 'none', label: 'None' },
];
export const DEFAULT_TRANSITION = 'turn';

export const FONTS: readonly (Choice & { family: string })[] = [
  { id: 'nunito', label: 'Friendly', family: "'Nunito Variable', sans-serif" },
  { id: 'festive', label: 'Festive', family: "'Mountains of Christmas', cursive" },
  { id: 'script', label: 'Handwriting', family: "'Dancing Script', cursive" },
  { id: 'serif', label: 'Classic', family: "Georgia, 'Times New Roman', serif" },
];

export const THEMES: readonly AlbumTheme[] = [
  {
    id: 'christmas',
    label: 'Christmas',
    stickers: [
      { id: 'tree', label: 'Christmas tree' },
      { id: 'bauble', label: 'Bauble' },
      { id: 'star', label: 'Star' },
      { id: 'snowflake', label: 'Snowflake' },
      { id: 'gift', label: 'Present' },
      { id: 'candy-cane', label: 'Candy cane' },
      { id: 'santa-hat', label: 'Santa hat' },
      { id: 'bell', label: 'Bell' },
      { id: 'holly', label: 'Holly' },
      { id: 'wreath', label: 'Wreath' },
      { id: 'stocking', label: 'Stocking' },
      { id: 'snowman', label: 'Snowman' },
      { id: 'gingerbread', label: 'Gingerbread man' },
      { id: 'reindeer', label: 'Reindeer' },
      { id: 'candle', label: 'Candle' },
      { id: 'lights', label: 'Fairy lights' },
    ],
    frames: ['lights', 'candy', 'holly', 'snow', 'gold'],
    patterns: ['snow', 'trees', 'stars', 'tartan'],
    effects: ['snow', 'stars', 'lights'],
    colors: [
      '#0b5d3b',
      '#a31a2a',
      '#d62839',
      '#1d3557',
      '#caa03a',
      '#fff8ec',
      '#ffffff',
      '#2b2d42',
    ],
    page: { color: '#0b5d3b', pattern: 'snow', animation: null },
    frame: { style: 'lights', color: '#7d0f1f', width: 24 },
    text: { font: 'festive', color: '#ffffff' },
  },
  {
    id: 'classic',
    label: 'Classic',
    stickers: [
      { id: 'heart', label: 'Heart' },
      { id: 'star', label: 'Star' },
      { id: 'sparkles', label: 'Sparkles' },
      { id: 'arrow', label: 'Arrow' },
    ],
    frames: ['simple', 'polaroid', 'rounded', 'double'],
    patterns: ['dots', 'stripes', 'grid'],
    effects: ['lights', 'petals', 'confetti'],
    colors: [
      '#fff8f1',
      '#ffffff',
      '#f59e5b',
      '#c2412d',
      '#0b7285',
      '#3b7a36',
      '#6f2378',
      '#3d2b2e',
    ],
    page: { color: '#fff8f1', pattern: null, animation: null },
    frame: { style: 'polaroid', color: '#ffffff', width: 18 },
    text: { font: 'script', color: '#3d2b2e' },
  },
];

/** Albums keep their theme's name; an unknown one (from a newer version) gets the plain look. */
export function themeById(id: string): AlbumTheme {
  return THEMES.find((t) => t.id === id) ?? THEMES[THEMES.length - 1];
}

/** All choices, the theme's own first. */
export function themedFirst(all: readonly Choice[], own: string[]): Choice[] {
  return [
    ...own.flatMap((id) => all.filter((c) => c.id === id)),
    ...all.filter((c) => !own.includes(c.id)),
  ];
}

export function stickerUrl(sticker: string): string {
  return `/album/stickers/${sticker}.svg`;
}

export function stickerLabel(sticker: string): string {
  const [theme, name] = sticker.split('/');
  return THEMES.find((t) => t.id === theme)?.stickers.find((s) => s.id === name)?.label ?? name;
}

export function fontFamily(id: string): string {
  return (FONTS.find((f) => f.id === id) ?? FONTS[0]).family;
}
