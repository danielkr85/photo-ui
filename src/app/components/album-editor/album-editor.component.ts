import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  ALBUM_TITLE_MAX_LENGTH,
  AlbumElement,
  MAX_CROP_ZOOM,
  MediaElement,
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from '../../models/album.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { AlbumService } from '../../services/album.service';
import { SensitiveService } from '../../services/sensitive.service';
import { ThemeService } from '../../services/theme.service';
import {
  angleTo,
  croppedPicture,
  frameOpening,
  Handle,
  move,
  resize,
  resizeCursor,
  snapAngle,
  turnedBack,
} from '../../shared/album-geometry';
import { PointerTracker, wheelFactor } from '../../shared/pointers';
import { AlbumBookComponent } from '../album-book/album-book.component';
import { AlbumPageComponent, placement } from '../album-page/album-page.component';
import { AlbumEditorStore } from './album-editor.store';
import { AlbumInspectorComponent } from './album-inspector.component';
import { AlbumMediaPickerComponent } from './album-media-picker.component';
import { AlbumMusicPanelComponent } from './album-music-panel.component';
import { AlbumPagePanelComponent } from './album-page-panel.component';
import { AlbumPageStripComponent } from './album-page-strip.component';
import { AlbumSharingComponent } from './album-sharing.component';
import { AlbumStickersComponent } from './album-stickers.component';

type Tab = 'photos' | 'stickers' | 'page' | 'music' | 'share';

interface Gesture {
  key: string;
  pointerId: number;
  kind: 'move' | 'rotate' | Handle;
  /** Pointer position at the start, on the page. */
  startX: number;
  startY: number;
  original: AlbumElement;
  /** Angle between the pointer and the element's own rotation when turning started. */
  offset: number;
  moved: boolean;
}

const HANDLES: (Handle & { name: string })[] = [
  { name: 'nw', sx: -1, sy: -1 },
  { name: 'n', sx: 0, sy: -1 },
  { name: 'ne', sx: 1, sy: -1 },
  { name: 'e', sx: 1, sy: 0 },
  { name: 'se', sx: 1, sy: 1 },
  { name: 's', sx: 0, sy: 1 },
  { name: 'sw', sx: -1, sy: 1 },
  { name: 'w', sx: -1, sy: 0 },
];
/** Pixels the pointer has to travel before a click becomes a drag. */
const DRAG_THRESHOLD = 4;
const REFRESH_MS = 60_000;
let gestures = 0;

/**
 * The album canvas: photos, videos, stickers and text are dragged, sized by their handles and turned on the page,
 * with the pointer or the keyboard. A double click moves a photo within its frame instead. Everything is saved as you go.
 */
@Component({
  selector: 'app-album-editor',
  imports: [
    RouterLink,
    AlbumBookComponent,
    AlbumPageComponent,
    AlbumInspectorComponent,
    AlbumMediaPickerComponent,
    AlbumMusicPanelComponent,
    AlbumPagePanelComponent,
    AlbumPageStripComponent,
    AlbumSharingComponent,
    AlbumStickersComponent,
  ],
  providers: [AlbumEditorStore],
  templateUrl: './album-editor.component.html',
  styleUrl: './album-editor.component.css',
})
export class AlbumEditorComponent {
  private readonly albumService = inject(AlbumService);
  private readonly sensitive = inject(SensitiveService);
  private readonly themes = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  readonly store = inject(AlbumEditorStore);

  readonly titleMax = ALBUM_TITLE_MAX_LENGTH;
  readonly maxZoom = MAX_CROP_ZOOM;
  readonly handles = HANDLES;
  readonly placement = placement;
  readonly tabs: { id: Tab; label: string; icon: string }[] = [
    { id: 'photos', label: 'Photos', icon: 'bi-images' },
    { id: 'stickers', label: 'Stickers', icon: 'bi-stars' },
    { id: 'page', label: 'Page', icon: 'bi-palette' },
    { id: 'music', label: 'Music', icon: 'bi-music-note-beamed' },
    { id: 'share', label: 'Share', icon: 'bi-people' },
  ];
  readonly tab = signal<Tab>('photos');
  readonly error = signal<string | null>(null);
  readonly leaveBlocked = signal(false);
  readonly dropping = signal(false);
  readonly cursor = resizeCursor;
  /** Kept while dragging, also when the pointer runs ahead of the handle. */
  readonly busyCursor = signal<string | null>(null);
  /** The page number (from 1) to show while trying out a transition. */
  readonly previewed = computed(() => {
    const index = this.store.preview();
    return index === null ? null : index + 1;
  });
  readonly status = computed(() => {
    const state = this.store.saveState();
    return state === 'saving' || (state === 'idle' && this.store.dirty())
      ? 'Saving…'
      : state === 'idle'
        ? 'Saved'
        : 'Not saved';
  });

  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private gesture: Gesture | null = null;
  /** What drags and pinches a photo within its frame. */
  private readonly cropPointers = new PointerTracker();
  private cropKey = '';
  private refreshedAt = Date.now();
  private leaveAnyway = false;

  constructor() {
    this.load();
    // The maker sees the album with the look it brings along.
    effect(() => {
      const look = this.store.siteTheme();
      if (look) {
        untracked(() => this.themes.wear(this.id, look));
      }
    });
    // The arrow keys move the photo right away, also after a click on the button beside the page.
    const croppedId = computed(() => this.store.cropping()?.id);
    afterRenderEffect(() => {
      const id = croppedId();
      if (id) {
        this.elementNode(id)?.focus();
      }
    });
    this.sensitive.changes.pipe(takeUntilDestroyed()).subscribe((unlocked) => {
      if (unlocked) {
        this.store.refreshItems();
      } else {
        this.store.cover();
      }
    });
  }

  load(): void {
    this.albumService.getAlbum(this.id).subscribe({
      next: (album) => {
        if (album.canEdit) {
          this.store.open(album);
        } else {
          void this.router.navigate(['/albums', album.id], { replaceUrl: true });
        }
      },
      error: (err) => this.error.set(apiErrorMessage(err, 'Failed to load the album.')),
    });
  }

  refresh(): void {
    if (Date.now() - this.refreshedAt > REFRESH_MS) {
      this.refreshedAt = Date.now();
      this.store.refreshItems();
    }
  }

  setTitle(title: string): void {
    this.store.change((c) => ({ ...c, title }), 'title');
  }

  // ---- Leaving ----

  /** Called by the router: saves what is left first. */
  async canLeave(): Promise<boolean> {
    if (this.leaveAnyway || (await this.store.flush())) {
      return true;
    }
    this.leaveBlocked.set(true);
    return false;
  }

  leaveWithoutSaving(): void {
    this.leaveAnyway = true;
    void this.router.navigate(['/albums', this.id]);
  }

  retry(): void {
    this.leaveBlocked.set(false);
    void this.store.flush();
  }

  /** Gone for good: nothing left to save. */
  deleted(): void {
    this.leaveAnyway = true;
    void this.router.navigate(['/albums']);
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.store.dirty() && !this.leaveAnyway) {
      void this.store.flush();
      event.preventDefault();
    }
  }

  // ---- Pointer ----

  pointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.gesture) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('.crop-bar')) {
      return;
    }
    if (this.store.cropping() && target.closest('.selection')) {
      if (!this.cropPointers.count) {
        this.cropKey = `gesture-${++gestures}`;
      }
      this.cropPointers.down(event);
      this.stage()?.nativeElement.setPointerCapture?.(event.pointerId);
      event.preventDefault();
      return;
    }
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset['handle'];
    if (!handle) {
      this.store.select(elementId(target));
    }
    const original = this.store.selected();
    // With a finger, the first tap selects and the next drag moves, so that the screen can still be scrolled.
    if (!original || (!handle && event.pointerType === 'touch')) {
      return;
    }
    const { x, y } = this.pagePoint(event);
    this.gesture = {
      key: `gesture-${++gestures}`,
      pointerId: event.pointerId,
      kind: handle === 'rotate' ? 'rotate' : (HANDLES.find((h) => h.name === handle) ?? 'move'),
      startX: x,
      startY: y,
      original,
      offset: original.rotation - angleTo(original, x, y),
      moved: false,
    };
    const { kind } = this.gesture;
    this.busyCursor.set(
      kind === 'move'
        ? 'move'
        : kind === 'rotate'
          ? 'grabbing'
          : resizeCursor(kind, original.rotation),
    );
    const stage = this.stage()?.nativeElement;
    stage?.setPointerCapture?.(event.pointerId);
    // For the keyboard to go on where the pointer stopped.
    this.elementNode(original.id)?.focus({ preventScroll: true });
    event.preventDefault();
  }

  pointerMove(event: PointerEvent): void {
    const step = this.cropPointers.move(event);
    if (step) {
      const scale = this.pagePoint(event).scale;
      this.cropBy(step.dx / scale, step.dy / scale, step.factor, step, this.cropKey);
      return;
    }
    const g = this.gesture;
    if (!g || g.pointerId !== event.pointerId) {
      return;
    }
    const { x, y, scale } = this.pagePoint(event);
    const dx = x - g.startX;
    const dy = y - g.startY;
    if (!g.moved && Math.hypot(dx, dy) * scale < DRAG_THRESHOLD) {
      return;
    }
    g.moved = true;
    const { kind, original } = g;
    this.store.update(() => {
      if (kind === 'move') {
        return move(original, dx, dy);
      }
      if (kind === 'rotate') {
        const angle = angleTo(original, x, y) + g.offset;
        return { ...original, rotation: snapAngle(angle, event.shiftKey) };
      }
      return resize(original, kind, dx, dy);
    }, g.key);
  }

  pointerUp(event: PointerEvent): void {
    if (this.cropPointers.up(event)) {
      return;
    }
    const g = this.gesture;
    if (!g || g.pointerId !== event.pointerId) {
      return;
    }
    this.gesture = null;
    this.busyCursor.set(null);
    if (!g.moved && g.kind === 'move') {
      // A click inside the selection means whatever is on top there.
      const below = document.elementsFromPoint?.(event.clientX, event.clientY) ?? [];
      const id = below.map(elementId).find((found) => found !== null);
      if (id) {
        this.store.select(id);
      }
    }
  }

  /** The browser took the pointer away: put things back. */
  pointerCancel(event: PointerEvent): void {
    if (this.cropPointers.up(event)) {
      return;
    }
    const g = this.gesture;
    this.gesture = null;
    this.busyCursor.set(null);
    if (g?.moved) {
      this.store.undo();
    }
  }

  dragOver(event: DragEvent): void {
    if (this.store.dragged) {
      event.preventDefault();
      this.dropping.set(true);
    }
  }

  drop(event: DragEvent): void {
    event.preventDefault();
    this.dropping.set(false);
    this.store.addDragged(this.pagePoint(event));
  }

  // ---- A photo within its frame ----

  /** A double click, or a double tap. */
  doubleClick(event: Event): void {
    if (!(event.target as HTMLElement).closest('.crop-bar')) {
      this.store.setCropping(true);
    }
  }

  cropWheel(event: WheelEvent): void {
    event.preventDefault();
    this.cropBy(0, 0, wheelFactor(event), { x: event.clientX, y: event.clientY }, 'crop');
  }

  zoomTo(zoom: number): void {
    this.store.recrop({ factor: zoom / (this.store.cropping()?.crop?.zoom ?? 1) });
  }

  /** The whole picture, for showing faintly what lies outside its frame. */
  ghost(e: MediaElement): { url: string | null; style: Record<string, string> } {
    const item = this.store.items().get(e.mediaId);
    const opening = frameOpening(e.width, e.height, e.frame);
    const picture = croppedPicture(e.crop, opening, this.store.ratio(e));
    const { rotate: _, ...style } = placement({
      ...picture,
      x: opening.x + picture.x,
      y: opening.y + picture.y,
      rotation: 0,
    });
    return { url: item?.previewUrl ?? item?.thumbUrl ?? null, style };
  }

  /** The controls lie over the half of the page where the photo isn't. */
  barOnTop(e: MediaElement): boolean {
    return e.y + e.height / 2 > PAGE_HEIGHT / 2;
  }

  /** Moves by page units and enlarges around a point on the screen. */
  private cropBy(
    dx: number,
    dy: number,
    factor: number,
    at: { x: number; y: number },
    key: string,
  ): void {
    const e = this.store.cropping();
    if (!e) {
      return;
    }
    const moved = turnedBack(dx, dy, e.rotation);
    const { x, y } = this.pagePoint({ clientX: at.x, clientY: at.y });
    const inside = turnedBack(x - e.x - e.width / 2, y - e.y - e.height / 2, e.rotation);
    const opening = frameOpening(e.width, e.height, e.frame);
    this.store.recrop(
      {
        dx: moved.x,
        dy: moved.y,
        factor,
        at: { x: inside.x + e.width / 2 - opening.x, y: inside.y + e.height / 2 - opening.y },
      },
      key,
    );
  }

  private elementNode(id: string): HTMLElement | null {
    return this.stage()?.nativeElement.querySelector<HTMLElement>(`[data-element="${id}"]`) ?? null;
  }

  private pagePoint(event: { clientX: number; clientY: number }): {
    x: number;
    y: number;
    scale: number;
  } {
    const rect = this.stage()!.nativeElement.getBoundingClientRect();
    const scale = rect.width / PAGE_WIDTH || 1;
    return {
      x: (event.clientX - rect.left) / scale,
      y: (event.clientY - rect.top) / scale,
      scale,
    };
  }

  // ---- Keyboard ----

  focused(event: FocusEvent): void {
    const id = elementId(event.target as HTMLElement);
    if (id && !this.gesture) {
      this.store.select(id);
    }
  }

  stageKey(event: KeyboardEvent): void {
    if (!this.store.selected() || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const step = event.shiftKey ? 50 : 10;
    const onBar = (event.target as HTMLElement).closest('.crop-bar') !== null;
    if (onBar && event.key !== 'Escape') {
      return; // its slider and buttons use the same keys
    }
    const cropKeys: Record<string, () => void> = {
      ArrowLeft: () => this.store.recrop({ dx: -step }),
      ArrowRight: () => this.store.recrop({ dx: step }),
      ArrowUp: () => this.store.recrop({ dy: -step }),
      ArrowDown: () => this.store.recrop({ dy: step }),
      '+': () => this.store.recrop({ factor: 1.1 }),
      '-': () => this.store.recrop({ factor: 1 / 1.1 }),
      Enter: () => this.store.setCropping(false),
      Escape: () => this.store.setCropping(false),
    };
    const actions: Record<string, () => void> = {
      ArrowLeft: () => this.store.nudge(-step, 0),
      ArrowRight: () => this.store.nudge(step, 0),
      ArrowUp: () => this.store.nudge(0, -step),
      ArrowDown: () => this.store.nudge(0, step),
      '+': () => this.scale(1.05),
      '-': () => this.scale(1 / 1.05),
      ',': () => this.store.rotate(-5),
      '.': () => this.store.rotate(5),
      Delete: () => this.store.removeSelected(),
      Backspace: () => this.store.removeSelected(),
      Escape: () => this.store.select(null),
      ...(this.store.croppable() && { Enter: () => this.store.setCropping(true) }),
    };
    const action = (this.store.cropping() ? cropKeys : actions)[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  }

  @HostListener('document:keydown', ['$event'])
  undoKey(event: KeyboardEvent): void {
    const typing = (event.target as HTMLElement).closest?.('input, textarea, select');
    if (typing || !(event.ctrlKey || event.metaKey)) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) {
        this.store.redo();
      } else {
        this.store.undo();
      }
    }
  }

  private scale(factor: number): void {
    this.store.update((e) => scaled(e, factor), 'scale');
  }
}

/** Bigger or smaller around the centre. */
export function scaled(e: AlbumElement, factor: number): AlbumElement {
  const grown = resize(
    { ...e, rotation: 0 },
    { sx: 1, sy: 1 },
    e.width * (factor - 1),
    e.height * (factor - 1),
  );
  return {
    ...move(grown, (e.width - grown.width) / 2, (e.height - grown.height) / 2),
    rotation: e.rotation,
  };
}

function elementId(target: Element): string | null {
  return target.closest<HTMLElement>('[data-element]')?.dataset['element'] ?? null;
}
