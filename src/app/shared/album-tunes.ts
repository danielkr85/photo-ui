/**
 * Built-in album music: carols in the public domain, written down as notes and played as a music box by
 * AlbumMusicService. All in C major.
 */
export interface Tune {
  id: string;
  label: string;
  /** Beats (quarter notes) per minute. */
  tempo: number;
  beatsPerBar: number;
  /** "C5 1.5" = note and beats; "-" is a rest; bars are separated by "|". */
  melody: string;
  /** One chord per bar. */
  chords: string;
}

export const CHORDS: Record<string, string[]> = {
  C: ['C3', 'G3', 'E4'],
  F: ['F3', 'C4', 'A4'],
  G: ['G3', 'D4', 'B4'],
  D: ['D3', 'A3', 'F#4'],
};

const JINGLE = `E4 1 E4 1 E4 2 | E4 1 E4 1 E4 2 | E4 1 G4 1 C4 1.5 D4 .5 | E4 4 |
  F4 1 F4 1 F4 1.5 F4 .5 | F4 1 E4 1 E4 1 E4 .5 E4 .5 |`;
const DECK = `G4 1.5 F4 .5 E4 1 D4 1 | C4 1 D4 1 E4 1 C4 1 | D4 .5 E4 .5 F4 .5 D4 .5 E4 1.5 D4 .5 |
  C4 1 B3 1 C4 2 |`;
const TREE = `C5 .75 C5 .25 C5 1 D5 1 | E5 .75 E5 .25 E5 1.5 E5 .5 | D5 .5 E5 .5 F5 1 B4 1 |`;

export const TUNES: readonly Tune[] = [
  {
    id: 'jingle-bells',
    label: 'Jingle Bells',
    tempo: 176,
    beatsPerBar: 4,
    melody: `${JINGLE} E4 1 D4 1 D4 1 E4 1 | D4 2 G4 2 | ${JINGLE} G4 1 G4 1 F4 1 D4 1 | C4 4`,
    chords: 'C C C C F C D G C C C C F C G C',
  },
  {
    id: 'silent-night',
    label: 'Silent Night',
    tempo: 96,
    beatsPerBar: 3,
    melody: `G4 1.5 A4 .5 G4 1 | E4 3 | G4 1.5 A4 .5 G4 1 | E4 3 | D5 2 D5 1 | B4 3 | C5 2 C5 1 | G4 3 |
      A4 2 A4 1 | C5 1.5 B4 .5 A4 1 | G4 1.5 A4 .5 G4 1 | E4 3 |
      A4 2 A4 1 | C5 1.5 B4 .5 A4 1 | G4 1.5 A4 .5 G4 1 | E4 3 |
      D5 2 D5 1 | F5 1.5 D5 .5 B4 1 | C5 3 | E5 3 | C5 1 G4 1 E4 1 | G4 1.5 F4 .5 D4 1 | C4 3 | - 3`,
    chords: 'C C C C G G C C F F C C F F C C G G C C C G C C',
  },
  {
    id: 'deck-the-halls',
    label: 'Deck the Halls',
    tempo: 152,
    beatsPerBar: 4,
    melody: `${DECK} ${DECK} D4 1.5 E4 .5 F4 1 D4 1 | E4 1.5 F4 .5 G4 1 D4 1 |
      E4 .5 F#4 .5 G4 1 A4 .5 B4 .5 C5 1 | B4 1 A4 1 G4 2 |
      G4 1.5 F4 .5 E4 1 D4 1 | C4 1 D4 1 E4 1 C4 1 | A4 .5 A4 .5 A4 .5 A4 .5 G4 1.5 F4 .5 | E4 1 D4 1 C4 2`,
    chords: 'C C G C C C G C G C C G C C F C',
  },
  {
    id: 'we-wish-you',
    label: 'We Wish You a Merry Christmas',
    tempo: 150,
    beatsPerBar: 3,
    melody: `- 2 G4 1 | C5 1 C5 .5 D5 .5 C5 .5 B4 .5 | A4 1 A4 1 A4 1 | D5 1 D5 .5 E5 .5 D5 .5 C5 .5 |
      B4 1 G4 1 G4 1 | E5 1 E5 .5 F5 .5 E5 .5 D5 .5 | C5 1 A4 1 G4 .5 G4 .5 | A4 1 D5 1 B4 1 | C5 2 G4 1 |
      C5 1 C5 1 C5 1 | B4 2 B4 1 | C5 1 B4 1 A4 1 | G4 2 D5 1 | E5 1 D5 1 C5 1 | G5 1 G4 1 G4 .5 G4 .5 |
      A4 1 D5 1 B4 1 | C5 3`,
    chords: 'C C F D G C F G C C G F G C C G C',
  },
  {
    id: 'o-christmas-tree',
    label: 'O Christmas Tree',
    tempo: 104,
    beatsPerBar: 3,
    melody: `- 2 G4 1 | ${TREE} D5 1 C5 1 G4 1 | ${TREE} D5 1 C5 1 - .5 G5 .5 |
      G5 .5 E5 .5 A5 1.5 G5 .5 | G5 .5 F5 .5 F5 1.5 F5 .5 | F5 .5 D5 .5 G5 1.5 F5 .5 | F5 .5 E5 .5 E5 1 G4 1 |
      ${TREE} D5 1 C5 1 - 1`,
    chords: 'C C C G C C C G C C G G C C C G C',
  },
];

export interface Note {
  /** Beats from the start. */
  at: number;
  beats: number;
  frequency: number;
}

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Equal temperament, A4 = 440 Hz. */
export function frequency(note: string): number {
  const match = /^([A-G])(#?)(\d)$/.exec(note);
  if (!match) {
    throw new Error(`Not a note: ${note}`);
  }
  const semitones = STEPS[match[1]] + (match[2] ? 1 : 0) + (Number(match[3]) - 4) * 12 - 9;
  return 440 * 2 ** (semitones / 12);
}

/** Melody and accompaniment as notes in time. */
export function readTune(tune: Tune): { melody: Note[]; chords: Note[]; beats: number } {
  const bars = tune.melody.split('|').map((bar) => bar.trim().split(/\s+/));
  const names = tune.chords.split(' ');
  const melody: Note[] = [];
  const chords: Note[] = [];
  bars.forEach((bar, index) => {
    const start = index * tune.beatsPerBar;
    let at = start;
    for (let i = 0; i < bar.length; i += 2) {
      const beats = Number(bar[i + 1]);
      if (bar[i] !== '-') {
        melody.push({ at, beats, frequency: frequency(bar[i]) });
      }
      at += beats;
    }
    if (at !== start + tune.beatsPerBar) {
      throw new Error(`${tune.id}: bar ${index + 1} has ${at - start} beats`);
    }
    CHORDS[names[index]].forEach((note, i) =>
      chords.push({ at: start + i, beats: tune.beatsPerBar - i, frequency: frequency(note) }),
    );
  });
  if (names.length !== bars.length) {
    throw new Error(`${tune.id}: ${names.length} chords for ${bars.length} bars`);
  }
  return { melody, chords, beats: bars.length * tune.beatsPerBar };
}
