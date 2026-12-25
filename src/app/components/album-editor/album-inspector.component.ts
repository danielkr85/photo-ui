import { Component, computed, inject } from '@angular/core';
import { AlbumElement } from '../../models/album.model';
import { FONTS, FRAMES, themedFirst } from '../../shared/album-themes';
import { ColorPickerComponent } from '../color-picker/color-picker.component';
import { AlbumEditorStore } from './album-editor.store';

/** The selected element's look: frame and caption, or text, and what all elements have. */
@Component({
  selector: 'app-album-inspector',
  imports: [ColorPickerComponent],
  templateUrl: './album-inspector.component.html',
})
export class AlbumInspectorComponent {
  readonly store = inject(AlbumEditorStore);
  readonly fonts = FONTS;
  readonly frames = computed(() => themedFirst(FRAMES, this.store.theme().frames));
  readonly name = computed(() => {
    const e = this.store.selected();
    return e?.kind === 'STICKER'
      ? 'Sticker'
      : e?.kind === 'TEXT'
        ? 'Text'
        : e && this.store.items().get(e.mediaId)?.type === 'VIDEO'
          ? 'Video'
          : 'Photo';
  });

  setStyle(style: string): void {
    this.store.setFrame(style ? { style } : null);
  }

  setCaption(caption: string): void {
    this.store.update(
      (e) => (e.kind === 'MEDIA' ? { ...e, caption: caption || null } : e),
      'caption',
    );
  }

  setText(change: { text?: string; font?: string; fontSize?: number; color?: string }): void {
    this.store.update((e) => (e.kind === 'TEXT' ? { ...e, ...change } : e), 'text');
  }

  setRotation(rotation: number): void {
    this.store.update((e): AlbumElement => ({ ...e, rotation }), 'rotation');
  }
}
