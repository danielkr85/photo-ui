import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MediaElement, MIN_TRIM_MS, VideoTrim } from '../../models/album.model';
import { VideoPartDirective } from '../../shared/video-part.directive';
import { AlbumEditorStore } from './album-editor.store';

const FILM_PICTURES = 12;

type Grip = 'start' | 'end' | 'both';

interface Opened {
  elementId: string;
  url: string;
  clipUrl: string | null;
  ratio: number;
}

/**
 * Picks the part of a video that plays in the album: two handles on a strip of pictures, while the part plays over and
 * over. Nothing changes on the page until "Use this part". The dialog's keys are its own.
 */
@Component({
  selector: 'app-album-video-trim',
  imports: [VideoPartDirective],
  templateUrl: './album-video-trim.component.html',
  styleUrls: ['../../shared/lightbox.css', './album-video-trim.component.css'],
})
export class AlbumVideoTrimComponent {
  private readonly store = inject(AlbumEditorStore);

  readonly opened = signal<Opened | null>(null);
  /** Of the whole video, in milliseconds; 0 until known. */
  readonly length = signal(0);
  readonly part = signal<VideoTrim>({ startMs: 0, endMs: 0 });
  readonly whole = computed(() => this.part().startMs === 0 && this.part().endMs === this.length());
  /** While a handle is held, the video shows that moment instead of playing. */
  readonly grip = signal<Grip | null>(null);
  readonly playing = signal(false);
  readonly failed = signal(false);
  readonly left = computed(() => this.percent(this.part().startMs));
  readonly right = computed(() => 100 - this.percent(this.part().endMs));
  readonly clock = clock;
  readonly minLength = MIN_TRIM_MS;

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly track = viewChild<ElementRef<HTMLElement>>('track');
  private readonly film = viewChild<ElementRef<HTMLCanvasElement>>('film');
  private readonly playhead = viewChild<ElementRef<HTMLElement>>('playhead');
  private held: { pointerId: number; x: number; original: VideoTrim } | null = null;

  constructor() {
    // A modal dialog keeps the focus inside and closes with Escape by itself.
    afterRenderEffect(() => {
      const dialog = this.dialog()?.nativeElement;
      if (dialog && !dialog.open) {
        dialog.showModal?.();
      }
    });
    afterRenderEffect((onCleanup) => {
      const url = this.opened()?.clipUrl;
      const film = this.film()?.nativeElement;
      if (url && film) {
        onCleanup(drawFilm(url, film));
      }
    });
    afterRenderEffect((onCleanup) => {
      if (this.opened()) {
        let frame = 0;
        const follow = () => {
          this.placePlayhead();
          frame = requestAnimationFrame(follow);
        };
        follow();
        onCleanup(() => cancelAnimationFrame(frame));
      }
    });
  }

  open(e: MediaElement): void {
    const item = this.store.items().get(e.mediaId);
    if (!item?.playbackUrl) {
      return;
    }
    this.failed.set(false);
    this.playing.set(false);
    this.grip.set(null);
    this.length.set(item.durationMs ?? 0);
    this.part.set(e.trim ?? { startMs: 0, endMs: item.durationMs ?? 0 });
    this.opened.set({
      elementId: e.id,
      url: item.playbackUrl,
      clipUrl: item.clipUrl,
      ratio: this.store.ratio(e),
    });
    // An entry of its own in the history, so a phone's back gesture closes this and not the editor.
    history.pushState({ ...history.state, albumTrim: true }, '');
  }

  /** The file itself knows its length best. */
  loaded(): void {
    const seconds = this.video()?.nativeElement.duration ?? 0;
    if (Number.isFinite(seconds) && seconds > 0) {
      const before = this.length();
      const length = Math.floor(seconds * 1000);
      this.length.set(length);
      this.part.update(({ startMs, endMs }) => {
        const end = !endMs || endMs === before ? length : Math.min(endMs, length);
        return { startMs: Math.max(0, Math.min(startMs, end - MIN_TRIM_MS)), endMs: end };
      });
    }
  }

  use(): void {
    const opened = this.opened();
    if (opened) {
      this.store.setTrim(opened.elementId, this.whole() ? null : this.part());
      this.close();
    }
  }

  all(): void {
    this.part.set({ startMs: 0, endMs: this.length() });
    this.play(0);
  }

  togglePlay(): void {
    const video = this.video()?.nativeElement;
    if (video?.paused) {
      void video.play()?.catch(() => undefined);
    } else {
      video?.pause();
    }
  }

  // ---- Handles ----

  pointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.held || !this.length()) {
      return;
    }
    const at = this.timeAt(event.clientX);
    const { startMs, endMs } = this.part();
    const grip =
      (event.target as HTMLElement).closest<HTMLElement>('[data-grip]')?.dataset['grip'] ??
      // Beside the part: the nearer end comes to the pointer.
      (Math.abs(at - startMs) <= Math.abs(at - endMs) ? 'start' : 'end');
    this.held = { pointerId: event.pointerId, x: event.clientX, original: this.part() };
    this.grip.set(grip as Grip);
    this.video()?.nativeElement.pause();
    this.track()?.nativeElement.setPointerCapture?.(event.pointerId);
    this.track()
      ?.nativeElement.querySelector<HTMLElement>(`[role=slider][data-grip="${grip}"]`)
      ?.focus();
    if (at < startMs || at > endMs) {
      this.held.original = this.moved(this.part(), grip as Grip, at - this.edge(grip as Grip));
      this.set(this.held.original);
    }
    event.preventDefault();
  }

  pointerMove(event: PointerEvent): void {
    const held = this.held;
    const grip = this.grip();
    if (held?.pointerId === event.pointerId && grip) {
      const by = this.timeAt(event.clientX, false) - this.timeAt(held.x, false);
      this.set(this.moved(held.original, grip, by));
    }
  }

  pointerUp(event: PointerEvent): void {
    if (this.held?.pointerId === event.pointerId) {
      // After moving the end, its last two seconds say most.
      const { startMs, endMs } = this.part();
      const from = this.grip() === 'end' ? Math.max(startMs, endMs - 2000) : startMs;
      this.held = null;
      this.grip.set(null);
      this.play(from);
    }
  }

  handleKey(event: KeyboardEvent, grip: Grip): void {
    const step = event.shiftKey ? 1000 : 100;
    const by: Record<string, number> = {
      ArrowLeft: -step,
      ArrowDown: -step,
      ArrowRight: step,
      ArrowUp: step,
      PageDown: -5000,
      PageUp: 5000,
      Home: -this.length(),
      End: this.length(),
    };
    if (event.key in by) {
      event.preventDefault();
      this.video()?.nativeElement.pause();
      this.part.set(this.moved(this.part(), grip, by[event.key]));
      this.seek(this.edge(grip));
    }
  }

  // ---- Closing ----

  cancel(event: Event): void {
    event.preventDefault();
    this.close();
  }

  close(): void {
    if (!this.opened()) {
      return;
    }
    if (history.state?.albumTrim) {
      history.back(); // continues in popped()
    } else {
      this.shut();
    }
  }

  @HostListener('window:popstate')
  popped(): void {
    if (this.opened()) {
      this.shut();
    }
  }

  private shut(): void {
    this.held = null;
    this.dialog()?.nativeElement.close?.(); // gives the focus back
    this.opened.set(null);
  }

  private set(part: VideoTrim): void {
    this.part.set(part);
    this.seek(this.edge(this.grip() ?? 'start'));
  }

  private edge(grip: Grip): number {
    return grip === 'end' ? this.part().endMs : this.part().startMs;
  }

  /** The part with one end (or both) moved, within the video and not too short. */
  private moved({ startMs, endMs }: VideoTrim, grip: Grip, by: number): VideoTrim {
    const length = this.length();
    const min = Math.min(MIN_TRIM_MS, length);
    const within = (ms: number, from: number, to: number) =>
      Math.round(Math.min(to, Math.max(from, ms)));
    if (grip === 'start') {
      return { startMs: within(startMs + by, 0, endMs - min), endMs };
    }
    if (grip === 'end') {
      return { startMs, endMs: within(endMs + by, startMs + min, length) };
    }
    const start = within(startMs + by, 0, length - (endMs - startMs));
    return { startMs: start, endMs: start + endMs - startMs };
  }

  private play(fromMs: number): void {
    this.seek(fromMs);
    void this.video()
      ?.nativeElement.play()
      ?.catch(() => undefined);
  }

  private seek(ms: number): void {
    const video = this.video()?.nativeElement;
    if (video) {
      video.currentTime = ms / 1000;
    }
  }

  private timeAt(clientX: number, inside = true): number {
    const { left, width } = this.track()!.nativeElement.getBoundingClientRect();
    const share = (clientX - left) / (width || 1);
    return (inside ? Math.min(1, Math.max(0, share)) : share) * this.length();
  }

  private percent(ms: number): number {
    return this.length() ? (ms / this.length()) * 100 : 0;
  }

  /** Written directly: nothing else changes with every picture of the video. */
  private placePlayhead(): void {
    const video = this.video()?.nativeElement;
    const line = this.playhead()?.nativeElement;
    if (video && line) {
      line.style.left = `${Math.min(100, this.percent(video.currentTime * 1000))}%`;
    }
  }
}

/** "0:07.4" */
export function clock(ms: number): string {
  const tenths = Math.round(ms / 100);
  const minutes = Math.floor(tenths / 600);
  return `${minutes}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}

/**
 * Pictures from all over the video, side by side. They come from its silent clip, a time-lapse of the whole of it, so
 * the large file isn't read for them.
 */
function drawFilm(clipUrl: string, canvas: HTMLCanvasElement): () => void {
  const clip = document.createElement('video');
  let next = 0;
  const seek = () => (clip.currentTime = ((next + 0.5) / FILM_PICTURES) * clip.duration);
  clip.muted = true;
  clip.playsInline = true;
  clip.preload = 'auto';
  clip.onloadeddata = () => {
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
    seek();
  };
  clip.onseeked = () => {
    const [width, height] = [canvas.width / FILM_PICTURES, canvas.height];
    const scale = Math.max(width / clip.videoWidth, height / clip.videoHeight);
    const [w, h] = [width / scale, height / scale];
    canvas
      .getContext('2d')
      ?.drawImage(
        clip,
        (clip.videoWidth - w) / 2,
        (clip.videoHeight - h) / 2,
        w,
        h,
        next * width,
        0,
        width,
        height,
      );
    if (++next < FILM_PICTURES) {
      seek();
    }
  };
  clip.src = clipUrl;
  return () => {
    clip.onloadeddata = clip.onseeked = null;
    clip.removeAttribute('src');
    clip.load();
  };
}
