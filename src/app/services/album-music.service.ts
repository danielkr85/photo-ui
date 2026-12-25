import { inject, Injectable, OnDestroy, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { AlbumMusic, AlbumSong } from '../models/album.model';
import { Note, readTune, TUNES } from '../shared/album-tunes';

/** Notes are handed to the browser this far ahead: background tabs only get a timer once a second. */
const LOOKAHEAD_S = 2.5;
const TICK_MS = 500;
/** The tempo of uploaded songs isn't known: a calm one. */
const SONG_BAR_S = 2.4;

/**
 * Plays an album's music, over and over: a built-in tune as a music box (Web Audio) or the uploaded songs in order.
 * Provide it in the component that shows the album, so it falls silent with it.
 *
 * Browsers only allow sound once the user has clicked or typed something. Opening an album from the list is such a
 * click; after loading the page directly, {@link waiting} is set until {@link retry} is called from one.
 */
@Injectable()
export class AlbumMusicService implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  /** What is playing: a tune's id or 'songs'; null while silent. */
  readonly playing = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly muted = signal(false);
  /** Wants to play, but the browser doesn't allow it yet. */
  readonly waiting = signal(false);
  /** Seconds per four beats, for things that move with the music. */
  readonly bar = signal(SONG_BAR_S);
  private held = false;
  private context: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private audio: HTMLAudioElement | null = null;

  play(music: AlbumMusic, songs: AlbumSong[]): void {
    this.stop();
    this.error.set(null);
    if (music.kind === 'TUNE') {
      this.playTune(music.tune);
    } else if (music.kind === 'SONGS' && songs.length) {
      this.playSongs(songs);
    }
  }

  stop(): void {
    clearInterval(this.timer);
    if (this.context) {
      this.context.onstatechange = null;
      this.context.close().catch(() => undefined);
      this.context = null;
    }
    if (this.audio) {
      this.audio.onended = this.audio.onerror = this.audio.onplaying = null;
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio = null;
    }
    this.playing.set(null);
    this.waiting.set(false);
  }

  /** The speaker button: sound off, on again where it was, or started if the browser held it back. */
  toggleMute(): void {
    if (!this.waiting()) {
      this.muted.update((muted) => !muted);
    }
    this.apply();
  }

  /** Falls silent for a while (a video is playing) and goes on where it was, unless muted. */
  hold(on: boolean): void {
    this.held = on;
    this.apply();
  }

  /** Call on a click or key press: the browser allows sound from then on. */
  retry(): void {
    if (this.waiting()) {
      this.apply();
    }
  }

  private apply(): void {
    const silent = this.muted() || this.held;
    if (this.context) {
      const change = silent ? this.context.suspend() : this.context.resume();
      change.catch(() => undefined);
      this.checkContext();
    }
    if (this.audio) {
      if (silent) {
        this.audio.pause();
        this.waiting.set(false);
      } else {
        this.playAudio(this.audio);
      }
    }
  }

  private checkContext(): void {
    const silent = this.muted() || this.held;
    this.waiting.set(!silent && this.context?.state === 'suspended');
  }

  private playAudio(audio: HTMLAudioElement): void {
    if (this.muted() || this.held) {
      return;
    }
    audio.play().catch((err: unknown) => {
      // Files that can't be played are reported to onerror instead.
      if (audio === this.audio && (err as Error)?.name === 'NotAllowedError') {
        this.waiting.set(true);
      }
    });
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private playTune(id: string | null): void {
    const tune = TUNES.find((t) => t.id === id);
    if (!tune) {
      this.error.set("This tune isn't available.");
      return;
    }
    const context = new AudioContext();
    this.context = context;
    context.onstatechange = () => this.checkContext();
    const out = context.createGain();
    out.gain.value = 0.35;
    out.connect(context.destination);
    const { melody, chords, beats } = readTune(tune);
    const second = 60 / tune.tempo;
    this.bar.set(4 * second);
    const notes = [
      ...melody.map((note) => ({ note, loud: 1, octave: 2 })),
      ...chords.map((note) => ({ note, loud: 0.3, octave: 1 })),
    ].sort((a, b) => a.note.at - b.note.at);
    const begin = context.currentTime + 0.1;
    let next = 0;
    let round = 0;
    const schedule = () => {
      for (;;) {
        const { note, loud, octave } = notes[next];
        const at = begin + (round * beats + note.at) * second;
        if (at > context.currentTime + LOOKAHEAD_S) {
          return;
        }
        if (at >= context.currentTime) {
          chime(context, out, note, at, loud, octave);
        }
        if (++next === notes.length) {
          next = 0;
          round++;
        }
      }
    };
    schedule();
    this.timer = setInterval(schedule, TICK_MS);
    this.playing.set(tune.id);
    this.apply();
  }

  private playSongs(songs: AlbumSong[]): void {
    const audio = this.document.createElement('audio');
    this.audio = audio;
    let index = 0;
    let failed = 0;
    const start = () => {
      audio.src = songs[index].url;
      this.playAudio(audio);
    };
    const next = () => {
      index = (index + 1) % songs.length;
      start();
    };
    audio.loop = songs.length === 1;
    audio.onplaying = () => {
      failed = 0;
      this.waiting.set(false);
    };
    audio.onended = next;
    audio.onerror = () => {
      if (++failed >= songs.length) {
        this.stop();
        this.error.set("The music couldn't be played.");
      } else {
        next();
      }
    };
    this.playing.set('songs');
    this.bar.set(SONG_BAR_S);
    start();
  }
}

/** One struck tooth of a music box: a clear tone with a glassy overtone, dying away. */
function chime(
  context: AudioContext,
  out: AudioNode,
  note: Note,
  at: number,
  loud: number,
  octave: number,
): void {
  const partials: [number, number, number][] = [
    [1, 0.5, 1.6],
    [3, 0.09, 0.5],
    [5.4, 0.03, 0.2],
  ];
  for (const [multiple, level, decay] of partials) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = note.frequency * octave * multiple;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level * loud, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    oscillator.connect(gain).connect(out);
    oscillator.start(at);
    oscillator.stop(at + decay);
  }
}
