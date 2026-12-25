import {
  afterRenderEffect,
  ApplicationRef,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, Observable, of, startWith, switchMap } from 'rxjs';
import { MediaDetail, MediaSummary } from '../../models/media.model';
import { MediaService } from '../../services/media.service';
import { formatDateTime } from '../../shared/format';
import { heroTransition } from '../../shared/hero-transition';
import { ZoomPanDirective } from '../../shared/zoom-pan.directive';
import { AlbumEditorStore } from './album-editor.store';

const SWIPE_PX = 50;
/** With this many items or fewer to go, more are asked for. */
const NEAR_END = 5;

/** `detail` is null if it could not be loaded. */
interface Large {
  id: string;
  detail: MediaDetail | null;
}

/**
 * Shows a photo or video of the picker large before it goes onto the page, and steps through the others in the list.
 * Uses the light preview (or a video's playable copy), never the original.
 */
@Component({
  selector: 'app-album-media-preview',
  imports: [ZoomPanDirective],
  templateUrl: './album-media-preview.component.html',
  styleUrls: ['../../shared/lightbox.css', './album-media-preview.component.css'],
  host: { '(window:popstate)': 'popped()' },
})
export class AlbumMediaPreviewComponent {
  private readonly mediaService = inject(MediaService);
  private readonly appRef = inject(ApplicationRef);
  readonly store = inject(AlbumEditorStore);

  readonly items = input.required<MediaSummary[]>();
  /** The list is running out. */
  readonly nearEnd = output<void>();

  private readonly openId = signal<string | null>(null);
  private readonly index = computed(() => this.items().findIndex((i) => i.id === this.openId()));
  readonly opened = computed(() => this.items()[this.index()] ?? null);
  readonly previous = computed(() =>
    this.items()
      .slice(0, Math.max(0, this.index()))
      .reverse()
      .find((i) => !i.locked),
  );
  readonly next = computed(() =>
    this.items()
      .slice(this.index() + 1)
      .find((i) => !i.locked),
  );
  private readonly answer = toSignal(
    toObservable(this.openId).pipe(
      switchMap((id): Observable<Large | null> =>
        id
          ? this.mediaService.getMedia(id).pipe(
              map((detail) => ({ id, detail })),
              catchError(() => of({ id, detail: null })),
              startWith(null),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );
  /** Links to the larger versions of the open item (the list only has thumbnails); null until they are here. */
  readonly large = computed(() => {
    const answer = this.answer();
    return answer?.id === this.openId() ? answer : null; // not the one before, just after a step
  });
  /** The item whose sharp picture has loaded. */
  readonly sharp = signal<string | null>(null);
  /** Reached from another photo, not from the list. */
  readonly stepped = signal(false);
  readonly ratio = computed(() => {
    const { width, height } = this.opened() ?? {};
    return width && height ? width / height : 4 / 3;
  });
  /** On its way to the page. */
  readonly adding = signal(false);
  readonly formatDateTime = formatDateTime;

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly zoom = viewChild(ZoomPanDirective);
  private touch: { x: number; y: number } | null = null;

  constructor() {
    // A modal dialog keeps the focus inside and closes with Escape by itself.
    afterRenderEffect(() => {
      const dialog = this.dialog()?.nativeElement;
      if (dialog && !dialog.open) {
        dialog.showModal?.();
      }
    });
    effect(() => {
      if (this.openId() && !this.opened()) {
        untracked(() => this.close()); // the list was loaded again, without it
      }
    });
  }

  open(id: string): void {
    this.adding.set(false);
    this.stepped.set(false);
    heroTransition(this.pictureInList(id), () => this.show(id), 'open', this.appRef);
    // An entry of its own in the history, so a phone's back gesture closes the photo and not the editor.
    history.pushState({ ...history.state, albumPreview: true }, '');
  }

  step(to: MediaSummary | undefined): void {
    if (to) {
      this.stepped.set(true);
      this.show(to.id);
    }
  }

  /** Puts it on the page and closes. */
  add(): void {
    this.adding.set(true);
    this.close();
  }

  /** Escape shows all of a zoomed photo first. */
  cancel(event: Event): void {
    const zoom = this.zoom();
    // The browser doesn't always let a page stop its dialog from closing.
    const stopped = event.cancelable;
    event.preventDefault();
    if (stopped && zoom?.zoomed()) {
      zoom.reset();
    } else {
      this.close();
    }
  }

  close(): void {
    if (!this.openId()) {
      return;
    }
    if (history.state?.albumPreview) {
      history.back(); // continues in popped()
    } else {
      this.shut();
    }
  }

  popped(): void {
    if (this.openId()) {
      this.shut();
    }
  }

  key(event: KeyboardEvent): void {
    event.stopPropagation(); // undo and the like are the editor's
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const inVideo = (event.target as HTMLElement).closest('video') !== null; // it has its own arrow keys
    const actions: Record<string, () => void> = {
      ...(!inVideo && {
        arrowleft: () => this.step(this.previous()),
        arrowright: () => this.step(this.next()),
      }),
      ...(this.opened()?.type === 'PHOTO' && {
        z: () => this.zoom()?.toggle(),
        '+': () => this.zoom()?.zoomBy(1),
        '=': () => this.zoom()?.zoomBy(1),
        '-': () => this.zoom()?.zoomBy(-1),
      }),
    };
    actions[event.key.toLowerCase()]?.();
  }

  touchStart(event: TouchEvent): void {
    const [first] = Array.from(event.touches);
    // Zoomed in, one finger moves the picture around.
    const swipes = event.touches.length === 1 && !this.zoom()?.zoomed();
    this.touch = swipes ? { x: first.clientX, y: first.clientY } : null;
  }

  touchEnd(event: TouchEvent): void {
    const end = event.changedTouches[0];
    if (!this.touch || !end) {
      return;
    }
    const dx = end.clientX - this.touch.x;
    const dy = end.clientY - this.touch.y;
    this.touch = null;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) {
      this.step(dx < 0 ? this.next() : this.previous());
    }
  }

  private show(id: string): void {
    this.openId.set(id);
    if (this.items().length - this.index() <= NEAR_END) {
      this.nearEnd.emit();
    }
  }

  /** The photo goes to its new place on the page, or back to the list. */
  private shut(): void {
    const opened = this.opened();
    const target =
      opened && ((this.adding() && this.place(opened)) || this.pictureInList(opened.id));
    heroTransition(
      target,
      () => {
        this.dialog()?.nativeElement.close?.(); // gives the focus back
        this.openId.set(null);
      },
      'close',
      this.appRef,
    );
  }

  private place(item: MediaSummary): HTMLElement | null {
    const before = this.store.selectedId();
    this.store.addMedia(item);
    const id = this.store.selectedId();
    if (id === before) {
      return null; // the page is full
    }
    this.appRef.tick(); // on the page now, still behind this dialog
    return document.querySelector<HTMLElement>(`.stage [data-element="${id}"] .picture`);
  }

  private pictureInList(id: string): HTMLElement | null {
    const cell = document.querySelector<HTMLElement>(`.cell[data-media-id="${id}"]`);
    cell?.scrollIntoView?.({ block: 'nearest' });
    return cell?.querySelector('img') ?? null;
  }
}
