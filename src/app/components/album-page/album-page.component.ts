import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import {
  AlbumCrop,
  AlbumElement,
  AlbumItem,
  AlbumPage,
  MediaElement,
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from '../../models/album.model';
import { fontFamily, stickerLabel, stickerUrl } from '../../shared/album-themes';
import { partUrl, VideoPartDirective } from '../../shared/video-part.directive';
import { AlbumEffectComponent } from '../album-effect/album-effect.component';
import { VideoBadgeComponent } from '../video-badge/video-badge.component';

/** A photo at least this much of the page is its background: pointing at it doesn't light it up. */
const BACKDROP_SHARE = 0.75;

/** Where an element goes, in page units (`--u`, a 1200th of the page's width: see the CSS). */
export function placement(e: {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}): Record<string, string> {
  return {
    left: `calc(var(--u) * ${e.x})`,
    top: `calc(var(--u) * ${e.y})`,
    width: `calc(var(--u) * ${e.width})`,
    height: `calc(var(--u) * ${e.height})`,
    rotate: `${e.rotation}deg`,
  };
}

/** How a picture (or clip) lies in its frame. In percent only, so it holds for every size of frame and picture. */
export function cropStyle(crop: AlbumCrop | null): Record<string, string> | null {
  if (!crop) {
    return null;
  }
  const { x, y, zoom } = crop;
  return {
    width: `${zoom * 100}%`,
    height: `${zoom * 100}%`,
    left: `${-x * (zoom - 1) * 100}%`,
    top: `${-y * (zoom - 1) * 100}%`,
    'object-position': `${x * 100}% ${y * 100}%`,
  };
}

/**
 * Draws one album page as wide as its container, always in the page's proportions. `view`: photos light up under the
 * pointer and can be opened, and videos play silently; `edit`: every element can be focused, and carries its id as data-element for the editor;
 * `thumb`: just a picture, from the small thumbnails.
 */
@Component({
  selector: 'app-album-page',
  imports: [AlbumEffectComponent, NgTemplateOutlet, VideoBadgeComponent, VideoPartDirective],
  templateUrl: './album-page.component.html',
  styleUrls: ['./album-fonts.css', './album-page.component.css'],
})
export class AlbumPageComponent {
  readonly page = input.required<AlbumPage>();
  readonly items = input.required<ReadonlyMap<string, AlbumItem>>();
  readonly mode = input<'view' | 'edit' | 'thumb'>('view');
  readonly selectedId = input<string | null>(null);
  /** An element with a photo or video was chosen (`view`). */
  readonly openElement = output<AlbumElement>();
  /** A picture failed to load: the links have probably expired. */
  readonly stale = output<void>();

  readonly hovered = signal<string | null>(null);
  /** With reduced motion, videos only move while pointed at. */
  private readonly still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  /** Videos whose clip has begun: until then the still picture shows. */
  readonly started = signal<ReadonlySet<string>>(new Set());
  readonly placement = placement;
  readonly cropStyle = cropStyle;
  readonly stickerUrl = stickerUrl;
  readonly fontFamily = fontFamily;
  readonly pattern = computed(() => {
    const pattern = this.page().background.pattern;
    return pattern ? `url(/album/patterns/${pattern}.svg)` : null;
  });

  item(e: AlbumElement): AlbumItem | null {
    return e.kind === 'MEDIA' ? (this.items().get(e.mediaId) ?? null) : null;
  }

  /** The silent clip, a time-lapse of the whole video. Of a part, the real thing plays, without its sound. */
  clip(e: MediaElement, item: AlbumItem): string | null {
    const plays = this.mode() === 'view' && (!this.still || this.hovered() === e.id);
    if (!plays) {
      return null;
    }
    return e.trim ? item.playbackUrl && partUrl(item.playbackUrl, e.trim) : item.clipUrl;
  }

  clipStarted(id: string): void {
    this.started.update((ids) => new Set(ids).add(id));
  }

  source(item: AlbumItem): string | null {
    return this.mode() === 'thumb' ? item.thumbUrl : (item.previewUrl ?? item.thumbUrl);
  }

  isButton(e: AlbumElement): boolean {
    return this.mode() === 'edit' || (this.mode() === 'view' && e.kind === 'MEDIA');
  }

  isBackdrop(e: AlbumElement): boolean {
    return e.width * e.height >= BACKDROP_SHARE * PAGE_WIDTH * PAGE_HEIGHT;
  }

  label(e: AlbumElement): string {
    switch (e.kind) {
      case 'STICKER':
        return `Sticker: ${stickerLabel(e.sticker)}`;
      case 'TEXT':
        return `Text: ${e.text}`;
      case 'MEDIA': {
        const item = this.item(e);
        const what = item?.type === 'VIDEO' ? 'Video' : 'Photo';
        return `${item?.locked ? 'Sensitive, locked: ' : ''}${what}${e.caption ? `: ${e.caption}` : ''}`;
      }
    }
  }

  choose(e: AlbumElement): void {
    if (this.mode() === 'view') {
      this.openElement.emit(e);
    }
  }
}
