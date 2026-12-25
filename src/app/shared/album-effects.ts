/** How the pieces of an animated background look; what they do is in album-effect.component.css. */
interface Recipe {
  count: number;
  /** Page units. */
  size: [number, number];
  opacity: [number, number];
  /** Seconds for one round of the first and second movement. Larger pieces are nearer, so they take less. */
  time: [number, number];
  time2: [number, number];
  /** Page units to either side. */
  sway: [number, number];
  colors: { onDark: string[]; onLight: string[] };
}

const PARTY = ['#ef476f', '#ffd166', '#06d6a0', '#4dabf7', '#b197fc', '#ff922b'];

const RECIPES: Record<string, Recipe> = {
  snow: {
    count: 90,
    size: [8, 30],
    opacity: [0.45, 0.95],
    time: [11, 24],
    time2: [2.5, 5],
    sway: [6, 28],
    colors: { onDark: ['#ffffff'], onLight: ['#9dbbd8', '#b4cbe2'] },
  },
  stars: {
    count: 56,
    size: [10, 44],
    opacity: [0.55, 1],
    time: [1.4, 4],
    time2: [1, 1],
    sway: [0, 0],
    colors: { onDark: ['#ffffff', '#fff3c4', '#ffe08a'], onLight: ['#e0a92e', '#eec35c'] },
  },
  lights: {
    count: 20,
    size: [60, 210],
    opacity: [0.16, 0.42],
    time: [3.5, 8],
    time2: [9, 20],
    sway: [15, 70],
    colors: {
      onDark: ['#ffd98a', '#ffb961', '#fff1cf'],
      onLight: ['#ffc46b', '#ffa95e', '#ffd98a'],
    },
  },
  confetti: {
    count: 44,
    size: [13, 26],
    opacity: [0.85, 1],
    time: [7, 14],
    time2: [1.6, 4],
    sway: [0, 0],
    colors: { onDark: PARTY, onLight: PARTY },
  },
  petals: {
    count: 34,
    size: [18, 38],
    opacity: [0.65, 0.95],
    time: [11, 21],
    time2: [2.5, 5],
    sway: [20, 60],
    colors: { onDark: ['#ffc9d8', '#ffb0c6'], onLight: ['#f79ab5', '#f7b4c8'] },
  },
  leaves: {
    count: 32,
    size: [22, 46],
    opacity: [0.75, 0.95],
    time: [9, 18],
    time2: [2.2, 4.5],
    sway: [25, 70],
    colors: {
      onDark: ['#e8892b', '#d9552b', '#e9b44c'],
      onLight: ['#d9742b', '#b5432a', '#d99a2b'],
    },
  },
};
/** In a thumbnail, more would only be a blur. */
const STILL_COUNT = 16;

/**
 * The pieces of an effect as styles, the same ones every time: turning between two snowy pages doesn't make the snow
 * jump. None for an unknown effect (from a newer version).
 */
export function particles(
  effect: string,
  background: string,
  still = false,
): Record<string, string>[] {
  const recipe = RECIPES[effect];
  if (!recipe) {
    return [];
  }
  const random = generator([...effect].reduce((sum, c) => sum * 31 + c.charCodeAt(0), 7));
  // Steps of these sizes fill a square evenly, however few there are: chance alone would leave heaps and holes.
  const spread = (i: number, step: number) => (i * step + random() * 0.08) % 1;
  const between = ([from, to]: [number, number], at = random()) => from + (to - from) * at;
  const colors = isLight(background) ? recipe.colors.onLight : recipe.colors.onDark;
  return Array.from(
    { length: still ? Math.min(STILL_COUNT, recipe.count) : recipe.count },
    (_, i) => {
      // Many small ones, few large ones.
      const near = random() ** 2;
      const time = between([recipe.time[1], recipe.time[0]], near * 0.7 + random() * 0.3);
      return {
        '--x': `${round(spread(i, 0.7549) * 104 - 2)}%`,
        '--y': `${round(spread(i, 0.5698) * 100)}%`,
        '--size': `${round(between(recipe.size, near))}`,
        '--opacity': `${round(between(recipe.opacity))}`,
        '--time': `${round(time)}s`,
        '--time-2': `${round(between(recipe.time2))}s`,
        '--delay': `${round(-spread(i, 0.5698) * time)}s`,
        '--sway': `${round(between(recipe.sway))}`,
        '--turn': `${Math.round(random() * 360)}deg`,
        '--color': colors[i % colors.length],
      };
    },
  );
}

/** Whether something white would hardly show on it. */
export function isLight(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 165;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Mulberry32: small, and the same numbers for the same seed. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
