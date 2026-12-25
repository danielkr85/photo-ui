import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  Album,
  AlbumBackground,
  AlbumContent,
  AlbumCrop,
  AlbumElement,
  AlbumFrame,
  AlbumItem,
  AlbumPage,
  AlbumSiteTheme,
  coveredItem,
  MAX_ELEMENTS,
  MAX_PAGES,
  MediaElement,
  VideoTrim,
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from '../../models/album.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { MediaSummary } from '../../models/media.model';
import { AlbumService } from '../../services/album.service';
import {
  fit,
  frameOpening,
  move,
  normalizeAngle,
  placeAt,
  recrop,
  restack,
} from '../../shared/album-geometry';
import { themeById } from '../../shared/album-themes';
import { newId } from '../../shared/ids';

const SAVE_DELAY_MS = 1200;
/** Changes of the same kind within this time are undone together (typing, sliders). */
const SAME_CHANGE_MS = 1500;
const MAX_UNDO = 100;
const PREVIEW_MS = 1000;

export type SaveState = 'idle' | 'saving' | 'failed' | 'conflict';
type Point = { x: number; y: number };
/** What is being dragged onto the page from a panel. */
export type Dragged = { media: MediaSummary } | { sticker: string };

/**
 * The album being edited: its content, undo history, selection, and saving. Every change goes through
 * {@link change}, which also saves it after a moment. One save runs at a time, each based on the version the last one
 * returned, so a change made in another window is noticed (409) instead of overwritten.
 */
@Injectable()
export class AlbumEditorStore implements OnDestroy {
  private readonly albumService = inject(AlbumService);

  /** As the server last sent it; the content being edited is in {@link content}. */
  readonly album = signal<Album | null>(null);
  readonly content = signal<AlbumContent | null>(null);
  readonly items = signal<ReadonlyMap<string, AlbumItem>>(new Map());
  readonly saveState = signal<SaveState>('idle');
  readonly saveError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  private readonly saved = signal<AlbumContent | null>(null);
  private readonly past = signal<AlbumContent[]>([]);
  private readonly future = signal<AlbumContent[]>([]);
  private readonly wantedPage = signal(0);
  readonly selectedId = signal<string | null>(null);

  readonly dirty = computed(() => this.content() !== this.saved());
  readonly canUndo = computed(() => this.past().length > 0);
  readonly canRedo = computed(() => this.future().length > 0);
  readonly theme = computed(() => themeById(this.content()?.theme ?? ''));
  readonly pages = computed(() => this.content()?.pages ?? []);
  readonly pageIndex = computed(() => Math.min(this.wantedPage(), this.pages().length - 1));
  readonly page = computed<AlbumPage | null>(() => this.pages()[this.pageIndex()] ?? null);
  readonly selected = computed<AlbumElement | null>(
    () => this.page()?.elements.find((e) => e.id === this.selectedId()) ?? null,
  );
  /** The selected element, if it shows a picture that can be moved within its frame. */
  readonly croppable = computed<MediaElement | null>(() => {
    const e = this.selected();
    return e?.kind === 'MEDIA' && this.items().get(e.mediaId)?.thumbUrl ? e : null;
  });
  private readonly cropId = signal<string | null>(null);
  /** The photo being moved and zoomed within its frame, which stays put meanwhile. */
  readonly cropping = computed(() => {
    const e = this.croppable();
    return e?.id === this.cropId() ? e : null;
  });
  readonly siteTheme = computed(() => this.content()?.siteTheme ?? null);
  /** Items on any page. */
  readonly placed = computed<ReadonlySet<string>>(
    () =>
      new Set(
        this.pages().flatMap((p) =>
          p.elements.flatMap((e) => (e.kind === 'MEDIA' ? [e.mediaId] : [])),
        ),
      ),
  );

  /** The page shown over the canvas while trying out a transition. */
  readonly preview = signal<number | null>(null);
  private previewTimer: ReturnType<typeof setTimeout> | undefined;

  dragged: Dragged | null = null;
  private version = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<boolean> | null = null;
  private lastKey: string | null = null;
  private lastAt = 0;

  // ---- Loading and saving ----

  open(album: Album): void {
    clearTimeout(this.timer);
    const { title, description, theme, siteTheme, pages, music } = album;
    const content = { title, description, theme, siteTheme, pages, music };
    this.album.set(album);
    this.version = album.version;
    this.content.set(content);
    this.saved.set(content);
    this.items.set(new Map(album.items.map((i) => [i.id, i])));
    this.past.set([]);
    this.future.set([]);
    this.lastKey = null;
    this.saveState.set('idle');
    this.saveError.set(null);
  }

  /** Fresh picture links and lock states; what is being edited stays. */
  refreshItems(): void {
    const id = this.album()?.id;
    if (id) {
      this.albumService.getAlbum(id).subscribe({
        next: (album) =>
          this.items.update(
            (old) => new Map([...old, ...album.items.map((i) => [i.id, i] as const)]),
          ),
        error: () => undefined,
      });
    }
  }

  cover(): void {
    this.items.update((old) => new Map([...old].map(([id, i]) => [id, coveredItem(i)])));
  }

  /** Sharing and songs are saved by themselves and leave the content alone. */
  updateFacts(album: Album): void {
    this.album.set(album);
    this.mergeItems(album.items);
  }

  /** Saves until nothing is left to save; false if that didn't work. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.dirty()) {
      if (!(await this.save())) {
        return false;
      }
    }
    return true;
  }

  ngOnDestroy(): void {
    clearTimeout(this.previewTimer);
    clearTimeout(this.timer);
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (this.dirty() && (await this.save()) && this.dirty()) {
        this.schedule();
      }
    }, SAVE_DELAY_MS);
  }

  private save(): Promise<boolean> {
    this.inFlight ??= this.send().finally(() => (this.inFlight = null));
    return this.inFlight;
  }

  private async send(): Promise<boolean> {
    const album = this.album();
    const content = this.content();
    if (!album || !content || this.saveState() === 'conflict') {
      return false;
    }
    if (!content.title.trim()) {
      this.saveState.set('failed');
      this.saveError.set('Give the album a title to save it.');
      return false;
    }
    this.saveState.set('saving');
    this.saveError.set(null);
    try {
      const result = await firstValueFrom(
        this.albumService.updateAlbum(album.id, { version: this.version, ...content }),
      );
      this.version = result.version;
      this.album.set(result);
      this.saved.set(content);
      this.mergeItems(result.items);
      this.saveState.set('idle');
      return true;
    } catch (err) {
      const conflict = err instanceof HttpErrorResponse && err.status === 409;
      this.saveState.set(conflict ? 'conflict' : 'failed');
      this.saveError.set(apiErrorMessage(err, 'The album could not be saved.'));
      return false;
    }
  }

  /** Keeps the links already in use: replacing them after every save would load all pictures again. */
  private mergeItems(fresh: AlbumItem[]): void {
    this.items.update((old) => {
      const next = new Map(old);
      for (const item of fresh) {
        const known = old.get(item.id);
        const usable = known?.previewUrl && known.previewUrl !== known.thumbUrl && !item.locked;
        next.set(
          item.id,
          usable
            ? {
                ...item,
                thumbUrl: known.thumbUrl,
                previewUrl: known.previewUrl,
                clipUrl: known.clipUrl,
              }
            : item,
        );
      }
      return next;
    });
  }

  // ---- Changes and undo ----

  /** `key`: successive changes with the same key are one step to undo. Gesture keys ("gesture…") don't time out. */
  change(update: (content: AlbumContent) => AlbumContent, key: string | null = null): void {
    const before = this.content();
    if (!before) {
      return;
    }
    const after = update(before);
    if (after === before) {
      return;
    }
    const now = Date.now();
    const goesOn =
      key !== null &&
      key === this.lastKey &&
      (key.startsWith('gesture') || now - this.lastAt < SAME_CHANGE_MS);
    if (!goesOn) {
      this.past.update((past) => [...past.slice(1 - MAX_UNDO), before]);
    }
    this.lastKey = key;
    this.lastAt = now;
    this.future.set([]);
    this.content.set(after);
    this.notice.set(null);
    this.schedule();
  }

  undo(): void {
    this.travel(this.past, this.future);
  }

  redo(): void {
    this.travel(this.future, this.past);
  }

  private travel(from: typeof this.past, to: typeof this.past): void {
    const target = from().at(-1);
    const current = this.content();
    if (target && current) {
      from.update((list) => list.slice(0, -1));
      to.update((list) => [...list, current]);
      this.lastKey = null;
      this.content.set(target);
      this.schedule();
    }
  }

  setSiteTheme(change: Partial<AlbumSiteTheme>): void {
    this.change((c) => ({ ...c, siteTheme: { ...c.siteTheme, ...change } }));
  }

  // ---- Pages ----

  showPage(index: number): void {
    this.wantedPage.set(Math.max(0, index));
    this.select(null);
  }

  addPage(): void {
    this.insertPage({
      id: newId(),
      background: this.page()?.background ?? this.theme().page,
      transition: this.page()?.transition ?? null,
      elements: [],
    });
  }

  duplicatePage(): void {
    const page = this.page();
    if (page) {
      const elements = page.elements.map((e) => ({ ...e, id: newId() }));
      this.insertPage({ ...page, id: newId(), elements });
    }
  }

  removePage(): void {
    if (this.pages().length > 1) {
      const index = this.pageIndex();
      this.setPages((pages) => pages.filter((_, i) => i !== index));
      this.showPage(Math.min(index, this.pages().length - 1));
    }
  }

  movePage(by: -1 | 1): void {
    this.movePageTo(this.pageIndex(), this.pageIndex() + by);
  }

  /** Puts a page in another place. The page being edited stays the one shown, wherever it ends up. */
  movePageTo(from: number, to: number): void {
    const shown = this.page();
    if (from !== to && this.pages()[from] && this.pages()[to]) {
      this.setPages((pages) => {
        const next = [...pages];
        next.splice(to, 0, ...next.splice(from, 1));
        return next;
      });
      this.wantedPage.set(this.pages().indexOf(shown!));
    }
  }

  setBackground(change: Partial<AlbumBackground>, everywhere = false): void {
    const index = this.pageIndex();
    this.setPages(
      (pages) =>
        pages.map((p, i) =>
          i === index || everywhere ? { ...p, background: { ...p.background, ...change } } : p,
        ),
      `background-${index}`,
    );
  }

  /** Sets how the shown page (or every page) appears, and shows it. */
  setTransition(transition: string, everywhere = false): void {
    const index = this.pageIndex();
    this.setPages((pages) =>
      pages.map((p, i) => (i === index || everywhere ? { ...p, transition } : p)),
    );
    this.previewTransition();
  }

  /** Turns to the shown page from the one before, over the canvas. */
  previewTransition(): void {
    const index = this.pageIndex();
    clearTimeout(this.previewTimer);
    if (index > 0) {
      this.preview.set(index - 1);
      this.previewTimer = setTimeout(() => {
        this.preview.set(index);
        this.previewTimer = setTimeout(() => this.preview.set(null), PREVIEW_MS);
      }, PREVIEW_MS / 2);
    }
  }

  private insertPage(page: AlbumPage): void {
    if (this.pages().length >= MAX_PAGES) {
      this.notice.set(`An album can have at most ${MAX_PAGES} pages.`);
      return;
    }
    const at = this.pageIndex() + 1;
    this.setPages((pages) => [...pages.slice(0, at), page, ...pages.slice(at)]);
    this.showPage(at);
  }

  private setPages(update: (pages: AlbumPage[]) => AlbumPage[], key: string | null = null): void {
    this.change((c) => ({ ...c, pages: update(c.pages) }), key);
  }

  // ---- Elements of the shown page ----

  select(id: string | null): void {
    if (id !== this.cropId()) {
      this.cropId.set(null);
    }
    this.selectedId.set(id);
  }

  addDragged(at: Point): void {
    const dragged = this.dragged;
    this.dragged = null;
    if (dragged && 'media' in dragged) {
      this.addMedia(dragged.media, at);
    } else if (dragged) {
      this.addSticker(dragged.sticker, at);
    }
  }

  addMedia(media: MediaSummary, at?: Point): void {
    if (!this.items().has(media.id)) {
      // Enough to show it until the first save returns the real thing.
      const item: AlbumItem = {
        id: media.id,
        type: media.type,
        width: media.width,
        height: media.height,
        durationMs: media.durationMs,
        opened: media.mine === (this.album()?.mine ?? true),
        ownerName: null,
        sensitive: media.sensitive,
        locked: media.locked,
        thumbUrl: media.thumbUrl,
        previewUrl: media.thumbUrl,
        clipUrl: media.clipUrl,
        playbackUrl: null,
      };
      this.items.update((items) => new Map(items).set(media.id, item));
    }
    this.add(
      {
        id: newId(),
        kind: 'MEDIA',
        x: 0,
        y: 0,
        ...fit(media.width, media.height, 460),
        rotation: 0,
        mediaId: media.id,
        frame: { ...this.theme().frame },
        crop: null,
        trim: null,
        caption: null,
      },
      at,
    );
  }

  addSticker(sticker: string, at?: Point): void {
    this.add(
      { id: newId(), kind: 'STICKER', x: 0, y: 0, width: 180, height: 180, rotation: 0, sticker },
      at,
    );
  }

  addText(): void {
    this.add({
      id: newId(),
      kind: 'TEXT',
      x: 0,
      y: 0,
      width: 620,
      height: 130,
      rotation: 0,
      text: 'Your text',
      fontSize: 84,
      ...this.theme().text,
    });
  }

  private add(element: AlbumElement, at?: Point): void {
    const count = this.page()?.elements.length ?? 0;
    if (count >= MAX_ELEMENTS) {
      this.notice.set(`A page can hold at most ${MAX_ELEMENTS} things.`);
      return;
    }
    // Without a place of its own, not exactly on top of the one added before.
    const shift = ((count % 7) - 3) * 45;
    const point = at ?? { x: PAGE_WIDTH / 2 + shift, y: PAGE_HEIGHT / 2 + shift * 0.6 };
    this.setElements((all) => [...all, placeAt(element, point.x, point.y)]);
    this.select(element.id);
  }

  /** Replaces the selected element's properties. */
  update(update: (e: AlbumElement) => AlbumElement, key: string | null = null): void {
    const id = this.selectedId();
    this.setElements((all) => all.map((e) => (e.id === id ? update(e) : e)), key && `${key}-${id}`);
  }

  setFrame(change: Partial<AlbumFrame> | null): void {
    this.update((e) => {
      if (e.kind !== 'MEDIA') {
        return e;
      }
      return { ...e, frame: change && { ...(e.frame ?? this.theme().frame), ...change } };
    }, 'frame');
  }

  /** Starts or ends moving the selected photo within its frame. */
  setCropping(on: boolean): void {
    this.cropId.set(on ? (this.croppable()?.id ?? null) : null);
  }

  /** The shape of an element's whole picture: width by height. */
  ratio(e: MediaElement): number {
    const { width, height } = this.items().get(e.mediaId) ?? {};
    return width && height ? width / height : 4 / 3;
  }

  /** Moves and enlarges the photo within its frame; in page units, as the turned frame sees it. */
  recrop(change: Parameters<typeof recrop>[3], key = 'crop'): void {
    this.setCrop((e) => {
      const opening = frameOpening(e.width, e.height, e.frame);
      return recrop(e.crop, opening, this.ratio(e), change);
    }, key);
  }

  resetCrop(): void {
    this.setCrop(() => null);
  }

  private setCrop(crop: (e: MediaElement) => AlbumCrop | null, key: string | null = null): void {
    this.update((e) => (e.kind === 'MEDIA' ? { ...e, crop: crop(e) } : e), key);
  }

  /** The part of a video that plays; null for all of it. */
  setTrim(elementId: string, trim: VideoTrim | null): void {
    this.setElements((all) =>
      all.map((e) => (e.id === elementId && e.kind === 'MEDIA' ? { ...e, trim } : e)),
    );
  }

  /** Gives every photo and video in the album the selected one's frame. */
  frameEverywhere(): void {
    const selected = this.selected();
    if (selected?.kind === 'MEDIA') {
      this.setPages((pages) =>
        pages.map((p) => ({
          ...p,
          elements: p.elements.map((e) =>
            e.kind === 'MEDIA' ? { ...e, frame: selected.frame && { ...selected.frame } } : e,
          ),
        })),
      );
    }
  }

  rotate(by: number): void {
    this.update((e) => ({ ...e, rotation: normalizeAngle(e.rotation + by) }), 'rotate');
  }

  removeSelected(): void {
    const id = this.selectedId();
    if (this.selected()) {
      this.setElements((all) => all.filter((e) => e.id !== id));
      this.select(null);
    }
  }

  duplicateSelected(): void {
    const e = this.selected();
    if (e) {
      this.add({ ...e, id: newId() }, { x: e.x + e.width / 2 + 40, y: e.y + e.height / 2 + 40 });
    }
  }

  restackSelected(to: 'front' | 'back' | 'up' | 'down'): void {
    const id = this.selectedId();
    if (id) {
      this.setElements((all) => restack(all, id, to));
    }
  }

  nudge(dx: number, dy: number): void {
    this.update((e) => move(e, dx, dy), 'nudge');
  }

  private setElements(
    update: (elements: AlbumElement[]) => AlbumElement[],
    key: string | null = null,
  ): void {
    const index = this.pageIndex();
    this.setPages(
      (pages) => pages.map((p, i) => (i === index ? { ...p, elements: update(p.elements) } : p)),
      key,
    );
  }
}
