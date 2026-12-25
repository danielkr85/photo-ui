import { DestroyRef, Directive, effect, ElementRef, inject, input } from '@angular/core';
import { VideoTrim } from '../models/album.model';

/** Browsers may land a little before the moment asked for. */
const TOLERANCE_S = 0.05;

/** The address of a video from which browsers load the part first, not the beginning. */
export function partUrl(url: string, part: VideoTrim | null): string {
  return part ? `${url}#t=${part.startMs / 1000}` : url;
}

/**
 * Keeps a video within a part of it, whatever its controls are asked to do. At the end it starts over (`partLoops`)
 * or pauses; playing on from there starts over too.
 */
@Directive({
  selector: 'video[appVideoPart]',
  host: {
    '(loadedmetadata)': 'keep()',
    '(timeupdate)': 'keep()',
    '(seeking)': 'keep()',
    '(play)': 'played()',
    '(ended)': 'ended()',
  },
})
export class VideoPartDirective {
  /** Null: all of it. */
  readonly part = input.required<VideoTrim | null>({ alias: 'appVideoPart' });
  readonly partLoops = input(false);
  private readonly video = inject<ElementRef<HTMLVideoElement>>(ElementRef).nativeElement;
  private frame: number | null = null;

  constructor() {
    effect(() => {
      if (this.part()) {
        this.keep();
      }
    });
    inject(DestroyRef).onDestroy(() => this.unwatch());
  }

  keep(): void {
    const part = this.part();
    if (!part || !this.video.readyState) {
      return;
    }
    const [start, end] = [part.startMs / 1000, part.endMs / 1000];
    const now = this.video.currentTime;
    if (now < start - TOLERANCE_S) {
      this.video.currentTime = start;
    } else if (now >= end) {
      if (this.partLoops()) {
        this.video.currentTime = start;
      } else {
        this.video.pause();
        if (now > end + TOLERANCE_S) {
          this.video.currentTime = end;
        }
      }
    }
  }

  played(): void {
    const part = this.part();
    if (part && this.video.currentTime >= part.endMs / 1000 - TOLERANCE_S) {
      this.video.currentTime = part.startMs / 1000;
    }
    this.watch();
  }

  /** The part goes on to the very end of the video. */
  ended(): void {
    const part = this.part();
    if (part && this.partLoops()) {
      this.video.currentTime = part.startMs / 1000;
      void this.video.play()?.catch(() => undefined);
    }
  }

  /** `timeupdate` comes only a few times a second, which would show some of what follows. */
  private watch(): void {
    if (this.frame === null && this.video.requestVideoFrameCallback) {
      this.frame = this.video.requestVideoFrameCallback(() => {
        this.frame = null;
        this.keep();
        this.watch();
      });
    }
  }

  private unwatch(): void {
    if (this.frame !== null) {
      this.video.cancelVideoFrameCallback(this.frame);
      this.frame = null;
    }
  }
}
