import { Component, computed, input } from '@angular/core';
import { particles } from '../../shared/album-effects';

/**
 * What moves over a page's background, behind everything on it: CSS only, in page units. `still` freezes it halfway,
 * with fewer pieces, for thumbnails; with reduced motion it stands still everywhere.
 */
@Component({
  selector: 'app-album-effect',
  template: `
    @for (piece of pieces(); track $index) {
      <i [style]="piece"></i>
    }
  `,
  styleUrl: './album-effect.component.css',
  host: {
    'aria-hidden': 'true',
    '[attr.data-effect]': 'effect()',
    '[class.still]': 'still()',
  },
})
export class AlbumEffectComponent {
  readonly effect = input.required<string>();
  /** The page's background: pieces are light on dark pages and the other way round. */
  readonly color = input.required<string>();
  readonly still = input(false);
  readonly pieces = computed(() => particles(this.effect(), this.color(), this.still()));
}
