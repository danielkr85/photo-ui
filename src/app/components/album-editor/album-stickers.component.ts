import { Component, computed, inject } from '@angular/core';
import { stickerUrl, THEMES } from '../../shared/album-themes';
import { AlbumEditorStore } from './album-editor.store';

/** The themed icons, the album's own theme first; click or drag them onto the page. */
@Component({
  selector: 'app-album-stickers',
  template: `
    @for (theme of themes(); track theme.id) {
      <h3 class="h6">{{ theme.label }}</h3>
      <div class="stickers mb-3">
        @for (sticker of theme.stickers; track sticker.id) {
          <button
            type="button"
            [attr.aria-label]="'Add ' + sticker.label"
            [title]="sticker.label"
            draggable="true"
            (dragstart)="drag($event, theme.id + '/' + sticker.id)"
            (dragend)="store.dragged = null"
            (click)="store.addSticker(theme.id + '/' + sticker.id)"
          >
            <img [src]="url(theme.id + '/' + sticker.id)" alt="" draggable="false" />
          </button>
        }
      </div>
    }
  `,
  styles: `
    .stickers {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
      gap: 0.5rem;
    }
    button {
      padding: 0.4rem;
      border: 1px solid var(--bs-border-color);
      border-radius: var(--bs-border-radius-sm);
      background: var(--bs-secondary-bg);
    }
    button:hover,
    button:focus-visible {
      outline: 3px solid var(--bs-primary);
    }
    img {
      width: 100%;
      aspect-ratio: 1;
    }
  `,
})
export class AlbumStickersComponent {
  readonly store = inject(AlbumEditorStore);
  readonly url = stickerUrl;
  readonly themes = computed(() => {
    const own = this.store.theme();
    return [own, ...THEMES.filter((t) => t !== own)];
  });

  drag(event: DragEvent, sticker: string): void {
    event.dataTransfer?.setData('text/plain', sticker); // Firefox drags nothing without data
    this.store.dragged = { sticker };
  }
}
