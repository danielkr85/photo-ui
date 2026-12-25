import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { AlbumElement, AlbumItem, AlbumPage } from '../../models/album.model';
import { DEFAULT_TRANSITION, TRANSITIONS } from '../../shared/album-themes';
import { AlbumPageComponent } from '../album-page/album-page.component';

/**
 * Shows one page of an album and turns to others with the transition the album maker chose for them. Going back plays
 * the same one the other way round.
 */
@Component({
  selector: 'app-album-book',
  imports: [AlbumPageComponent],
  template: `
    <div class="book" [attr.data-transition]="turn().transition" [class.back]="turn().back">
      @for (current of shown(); track current.id) {
        <app-album-page
          class="page"
          animate.enter="enter"
          animate.leave="leave"
          [page]="current"
          [items]="items()"
          (openElement)="openElement.emit($event)"
          (stale)="stale.emit()"
        />
      }
    </div>
  `,
  styleUrl: './album-book.component.css',
})
export class AlbumBookComponent {
  readonly pages = input.required<AlbumPage[]>();
  readonly index = input.required<number>();
  readonly items = input.required<ReadonlyMap<string, AlbumItem>>();
  readonly openElement = output<AlbumElement>();
  readonly stale = output<void>();

  readonly shown = computed(() => this.pages().slice(this.index(), this.index() + 1));
  readonly turn = linkedSignal<number, { index: number; back: boolean; transition: string }>({
    source: this.index,
    computation: (index, previous) => {
      const from = previous?.value.index;
      if (from === undefined) {
        return { index, back: false, transition: 'fade' }; // opening the album
      }
      const wanted = this.pages()[Math.max(index, from)]?.transition ?? DEFAULT_TRANSITION;
      const known = TRANSITIONS.some((t) => t.id === wanted);
      return { index, back: index < from, transition: known ? wanted : DEFAULT_TRANSITION };
    },
  });
}
