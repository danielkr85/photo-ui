import {
  afterRenderEffect,
  ApplicationRef,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Album, AlbumElement, AlbumItem, coveredItem } from '../../models/album.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { AlbumMusicService } from '../../services/album-music.service';
import { AlbumService } from '../../services/album.service';
import { SensitiveService } from '../../services/sensitive.service';
import { ThemeService } from '../../services/theme.service';
import { heroTransition } from '../../shared/hero-transition';
import { partUrl, VideoPartDirective } from '../../shared/video-part.directive';
import { ZoomPanDirective } from '../../shared/zoom-pan.directive';
import { AlbumBookComponent } from '../album-book/album-book.component';
import { SoundButtonComponent } from '../sound-button/sound-button.component';

/** Ask for fresh links at most this often when pictures fail to load. */
const REFRESH_MS = 60_000;
const SWIPE_PX = 50;
/** In full screen, the controls leave when the mouse has rested this long. */
const IDLE_MS = 2500;

/**
 * An album for looking at: one page at a time (?page=2), photos and videos open large. Everything comes with the
 * album itself, because people it is shared with can't open the items in the library. Its music plays from the start; F or
 * the button shows it full screen, where the page can be zoomed like the opened photos.
 */
@Component({
  selector: 'app-album-viewer',
  imports: [
    AlbumBookComponent,
    RouterLink,
    SoundButtonComponent,
    VideoPartDirective,
    ZoomPanDirective,
  ],
  providers: [AlbumMusicService],
  templateUrl: './album-viewer.component.html',
  styleUrls: ['../../shared/lightbox.css', './album-viewer.component.css'],
})
export class AlbumViewerComponent {
  private readonly albumService = inject(AlbumService);
  private readonly sensitive = inject(SensitiveService);
  private readonly themes = inject(ThemeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly appRef = inject(ApplicationRef);
  readonly music = inject(AlbumMusicService);
  readonly partUrl = partUrl;

  private readonly id = this.route.snapshot.paramMap.get('id')!;
  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  readonly album = signal<Album | null>(null);
  readonly error = signal<string | null>(null);
  readonly items = computed<ReadonlyMap<string, AlbumItem>>(
    () => new Map(this.album()?.items.map((i) => [i.id, i])),
  );
  readonly pageCount = computed(() => this.album()?.pages.length ?? 0);
  readonly pageIndex = computed(() => {
    const wanted = Number(this.params().get('page') ?? 1) - 1;
    return Math.min(Math.max(0, Number.isInteger(wanted) ? wanted : 0), this.pageCount() - 1);
  });
  readonly hasMusic = computed(() => {
    const album = this.album();
    return album?.music.kind === 'TUNE' || (album?.music.kind === 'SONGS' && !!album.songs.length);
  });
  /** Full screen: the browser's own where it allows it, else the page's. */
  readonly full = signal(false);
  /** Full screen, and the mouse has rested for a while: only the page is shown. */
  readonly idle = signal(false);
  /** The item whose sharp picture has loaded. */
  readonly sharp = signal<string | null>(null);
  /** The open photo was reached from another one, not from the page. */
  readonly stepped = signal(false);
  readonly hasLocked = computed(() => !!this.album()?.items.some((i) => i.locked));

  /** Everything that can be opened, page by page. */
  private readonly gallery = computed(() =>
    (this.album()?.pages ?? []).flatMap((page, index) =>
      page.elements.flatMap((e) => {
        const item = e.kind === 'MEDIA' ? this.items().get(e.mediaId) : undefined;
        return e.kind === 'MEDIA' && item ? [{ element: e, item, page: index }] : [];
      }),
    ),
  );
  private readonly openId = signal<string | null>(null);
  private readonly openIndex = computed(() =>
    this.gallery().findIndex((g) => g.element.id === this.openId()),
  );
  readonly opened = computed(() => this.gallery()[this.openIndex()] ?? null);
  /** Width by height of the open photo; a common shape if the server doesn't know. */
  readonly ratio = computed(() => {
    const { width, height } = this.opened()?.item ?? {};
    return width && height ? width / height : 4 / 3;
  });
  readonly hasPrevious = computed(() => this.openIndex() > 0);
  readonly hasNext = computed(() => this.openIndex() < this.gallery().length - 1);

  private readonly show = viewChild<ElementRef<HTMLElement>>('show');
  private readonly pageZoom = viewChild('pageZoom', { read: ZoomPanDirective });
  private readonly photoZoom = viewChild('photoZoom', { read: ZoomPanDirective });
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private loadedAt = 0;
  private touch: { x: number; y: number } | null = null;

  constructor() {
    this.load();
    this.sensitive.changes.pipe(takeUntilDestroyed()).subscribe((unlocked) => {
      if (unlocked) {
        this.load();
      } else {
        this.album.update((a) => a && { ...a, items: a.items.map(coveredItem) });
      }
    });
    effect((onCleanup) => {
      if (this.full()) {
        onCleanup(this.watchIdle());
      }
    });
    // A modal dialog keeps the focus inside and closes with Escape by itself.
    afterRenderEffect(() => {
      const dialog = this.dialog()?.nativeElement;
      if (dialog && !dialog.open) {
        dialog.showModal?.();
      }
    });
  }

  load(): void {
    this.loadedAt = Date.now();
    this.error.set(null);
    this.albumService.getAlbum(this.id).subscribe({
      next: (album) => {
        const first = !this.album();
        this.album.set(album);
        this.themes.wear(album.id, album.siteTheme);
        if (first) {
          this.music.play(album.music, album.songs);
        }
      },
      error: (err) => {
        if (!this.album()) {
          this.error.set(apiErrorMessage(err, 'Failed to load the album.'));
        }
      },
    });
  }

  /** Links to pictures stop working after a while. */
  refresh(): void {
    if (Date.now() - this.loadedAt > REFRESH_MS) {
      this.load();
    }
  }

  turn(by: number): void {
    const page = this.pageIndex() + by;
    if (page >= 0 && page < this.pageCount()) {
      this.goTo(page);
    }
  }

  open(element: AlbumElement): void {
    const item = element.kind === 'MEDIA' ? this.items().get(element.mediaId) : null;
    if (item?.locked) {
      this.sensitive.whenUnlocked(() => undefined);
    } else if (item) {
      this.stepped.set(false);
      heroTransition(
        this.pictureOf(element.id),
        () => this.showItem(element.id),
        'open',
        this.appRef,
      );
      // An entry of its own in the history, so a phone's back gesture closes the photo and not the album.
      history.pushState({ ...history.state, albumPhoto: true }, '');
    }
  }

  step(by: number): void {
    const next = this.gallery()[this.openIndex() + by];
    if (next) {
      this.stepped.set(true);
      this.showItem(next.element.id);
    }
  }

  /** Escape shows all of a zoomed photo first. */
  cancel(event: Event): void {
    const zoom = this.photoZoom();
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
    if (history.state?.albumPhoto) {
      history.back(); // continues in popped()
    } else {
      this.shut();
    }
  }

  @HostListener('window:popstate')
  popped(): void {
    if (this.openId()) {
      this.shut();
    }
  }

  unlock(): void {
    this.sensitive.whenUnlocked(() => undefined); // loads the album again through `changes`
  }

  // ---- Full screen ----

  toggleFull(): void {
    const on = !this.full();
    this.full.set(on);
    if (on) {
      void this.show()
        ?.nativeElement.requestFullscreen?.()
        .catch(() => undefined);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }

  /** Leaving the browser's full screen (Escape, a swipe) leaves ours too. */
  @HostListener('document:fullscreenchange')
  fullscreenChanged(): void {
    if (!document.fullscreenElement) {
      this.full.set(false);
    }
  }

  /** Hides the controls while the mouse rests; moving, tapping or tabbing brings them back. */
  private watchIdle(): () => void {
    let timer: ReturnType<typeof setTimeout>;
    let at = '';
    const wake = () => {
      this.idle.set(false);
      clearTimeout(timer);
      timer = setTimeout(() => this.idle.set(true), IDLE_MS);
    };
    const moved = (event: PointerEvent) => {
      // Browsers also report a move when something changes under a resting mouse.
      const now = `${event.screenX} ${event.screenY}`;
      if (now !== at) {
        at = now;
        wake();
      }
    };
    const tabbed = (event: KeyboardEvent) => event.key === 'Tab' && wake();
    // Not host listeners: those would render the page again with every move.
    document.addEventListener('pointermove', moved);
    document.addEventListener('pointerdown', wake);
    document.addEventListener('keydown', tabbed);
    wake();
    return () => {
      clearTimeout(timer);
      this.idle.set(false);
      document.removeEventListener('pointermove', moved);
      document.removeEventListener('pointerdown', wake);
      document.removeEventListener('keydown', tabbed);
    };
  }

  // ---- Sound ----

  /** The first click or key press anywhere lets music start that the browser held back. */
  @HostListener('document:click', ['$event'])
  @HostListener('document:keydown', ['$event'])
  allowSound(event: Event): void {
    if (!(event.target as Element).closest?.('[data-sound]')) {
      this.music.retry(); // the speaker button does it itself
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.full() && !this.openId()) {
      if (this.pageZoom()?.zoomed()) {
        this.pageZoom()?.reset();
        return;
      }
      this.toggleFull(); // without the browser's own full screen, nobody else does it
      return;
    }
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    // A video's own controls use the arrow keys too; menus and the PIN dialog are not ours.
    const busy = (event.target as HTMLElement).closest?.('video, input, .dropdown-menu');
    if (busy || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    if (event.key.toLowerCase() === 'f' && !this.openId()) {
      this.toggleFull();
    }
    this.zoomKey(event.key.toLowerCase());
    if (!by) {
      return;
    }
    if (this.openId()) {
      this.step(by);
    } else {
      this.turn(by);
    }
  }

  /** What the zoom keys and swiping are about now: the open photo, or the page in full screen. */
  private zoomable(): ZoomPanDirective | undefined {
    return this.openId() ? this.photoZoom() : this.full() ? this.pageZoom() : undefined;
  }

  private zoomKey(key: string): void {
    const zoom = this.zoomable();
    if (key === 'z') {
      zoom?.toggle();
    } else if (key === '+' || key === '=') {
      zoom?.zoomBy(1);
    } else if (key === '-') {
      zoom?.zoomBy(-1);
    }
  }

  touchStart(event: TouchEvent): void {
    const [first] = Array.from(event.touches);
    // Zoomed in, one finger moves the picture around.
    const swipes = event.touches.length === 1 && !this.zoomable()?.zoomed();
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
      const by = dx < 0 ? 1 : -1;
      if (this.openId()) {
        this.step(by);
      } else {
        this.turn(by);
      }
    }
  }

  private showItem(elementId: string): void {
    this.openId.set(elementId);
    // The music waits while a video plays its own sound.
    this.music.hold(this.opened()?.item.type === 'VIDEO');
  }

  /** The photo goes back to its place, if that is on the page being shown. */
  private shut(): void {
    const opened = this.opened();
    heroTransition(
      opened && this.pictureOf(opened.element.id),
      () => {
        this.openId.set(null);
        this.music.hold(false);
      },
      'close',
      this.appRef,
    );
    if (opened && opened.page !== this.pageIndex()) {
      this.goTo(opened.page);
    }
  }

  private pictureOf(elementId: string): HTMLElement | null {
    const elements = this.show()?.nativeElement.querySelectorAll<HTMLElement>('[data-element]');
    const element = Array.from(elements ?? []).find((e) => e.dataset['element'] === elementId);
    return element?.querySelector<HTMLElement>('.picture') ?? null; // a video's clip lies over its still
  }

  private goTo(page: number): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: page ? page + 1 : null },
      replaceUrl: true,
    });
  }
}
