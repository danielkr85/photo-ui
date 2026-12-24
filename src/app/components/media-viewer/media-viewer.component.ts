import {
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  input,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  MEDIA_DESCRIPTION_MAX_LENGTH,
  MEDIA_TITLE_MAX_LENGTH,
  MediaDetail,
  MediaUpdateRequest,
} from '../../models/media.model';
import { Tag, TAG_NAME_MAX_LENGTH } from '../../models/tag.model';
import { User } from '../../models/user.model';
import { AuthService } from '../../services/auth.service';
import { AdminMediaService, MediaService } from '../../services/media.service';
import { SensitiveService } from '../../services/sensitive.service';
import { TagService } from '../../services/tag.service';
import { AdminUserService } from '../../services/user.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { tagColorClass } from '../../shared/tag-color';
import {
  formatBytes,
  formatDateTime,
  fromDateTimeLocal,
  toDateTimeLocal,
  formatDuration,
} from '../../shared/format';

/** Originals every current browser can show; others (HEIC, RAW) are zoomed through their preview. */
const BROWSER_FORMATS: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
]);

type Load =
  | { kind: 'loading' }
  | { kind: 'locked' }
  | { kind: 'error'; message: string }
  | { kind: 'loaded'; media: MediaDetail };

/**
 * Full-screen view of one item: the preview, its details, and (for the owner only) metadata and tag editing.
 * Arrow keys move between items, Escape (or the browser's Back) closes, F or a tap on the photo toggles full screen,
 * Z shows the original pixel for pixel (and stays on, at the same spot, while moving between items).
 */
@Component({
  selector: 'app-media-viewer',
  imports: [ReactiveFormsModule],
  templateUrl: './media-viewer.component.html',
  styleUrl: './media-viewer.component.css',
})
export class MediaViewerComponent implements OnInit {
  protected readonly tagColorClass = tagColorClass;
  private readonly mediaService = inject(MediaService);
  private readonly adminMediaService = inject(AdminMediaService);
  private readonly adminUserService = inject(AdminUserService);
  protected readonly auth = inject(AuthService);
  private readonly tagService = inject(TagService);
  private readonly sensitive = inject(SensitiveService);
  private readonly destroyRef = inject(DestroyRef);

  readonly mediaId = input.required<string>();
  readonly hasPrev = input(false);
  readonly hasNext = input(false);
  /** The grid's thumbnail, shown at once (and kept under the preview until it has loaded). */
  readonly thumbUrl = input<string | null>(null);
  /** Every tag, for the tag picker. */
  readonly allTags = input<Tag[]>([]);
  /** Shown on the photo, in full screen too, to tell similar items apart while stepping through them. */
  readonly caption = input<string | null>(null);
  /** Zooms every item to this many pixels wide, so copies of different sizes line up; null: its own width. */
  readonly zoomWidth = input<number | null>(null);
  /** False when this is the last copy of a picture, which mustn't be deleted. */
  readonly allowTrash = input(true);

  readonly closed = output<void>();
  readonly prev = output<void>();
  readonly next = output<void>();
  /** After the owner saved a change, so the grid can update. */
  readonly changed = output<MediaDetail>();
  readonly tagCreated = output<Tag>();
  /** The item was moved to the trash. */
  readonly trashed = output<MediaDetail>();

  readonly serverError = serverError;
  readonly formatBytes = formatBytes;
  readonly formatDuration = formatDuration;
  readonly formatDateTime = formatDateTime;
  readonly titleMax = MEDIA_TITLE_MAX_LENGTH;
  readonly tagNameMax = TAG_NAME_MAX_LENGTH;

  private readonly load = signal<Load>({ kind: 'loading' });
  /** What to show: a sensitive item is covered as soon as the lock is back on. */
  readonly state = computed<Load>(() => {
    const load = this.load();
    return load.kind === 'loaded' && load.media.sensitive && !this.sensitive.unlocked()
      ? { kind: 'locked' }
      : load;
  });
  private readonly reloads = signal(0);
  readonly media = computed(() => {
    const s = this.state();
    return s.kind === 'loaded' ? s.media : null;
  });
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);
  readonly tagError = signal<string | null>(null);
  readonly tagSaving = signal(false);
  readonly newTag = signal('');
  readonly imageLoaded = signal(false);
  readonly trashing = signal(false);
  /** Asking "Move to trash?" before deleting. */
  readonly confirmingTrash = signal(false);
  /** Full screen: the photo alone. The browser's own full screen where it allows it, else the page's. */
  readonly immersive = signal(false);
  /** Full quality: the original, larger than the screen, to be dragged or scrolled around. */
  readonly zoomed = signal(false);
  readonly original = signal<'loading' | 'shown' | 'failed'>('loading');
  /** What zooming shows; null for items that can't be zoomed. */
  readonly zoom = computed(() => {
    const m = this.media();
    if (!m || m.type !== 'PHOTO' || !m.previewUrl || !m.width || !m.height) {
      return null;
    }
    return {
      // One image pixel per screen pixel.
      width: (this.zoomWidth() ?? m.width) / (window.devicePixelRatio || 1),
      ratio: `${m.width} / ${m.height}`,
      previewUrl: m.previewUrl,
      originalUrl: BROWSER_FORMATS.has(m.mimeType) ? m.originalUrl : null,
    };
  });
  readonly markingSensitive = signal(false);
  readonly actionError = signal<string | null>(null);
  /** Users to choose a new owner from (admins); null until asked for. */
  readonly ownerChoices = signal<User[] | null>(null);
  readonly ownerSaving = signal(false);

  /** Tags not on the item yet, for the picker's suggestions. */
  readonly availableTags = computed(() => {
    const on = new Set(this.media()?.tags.map((t) => t.id) ?? []);
    return this.allTags().filter((t) => !on.has(t.id));
  });
  readonly camera = computed(() => {
    const m = this.media();
    if (!m) {
      return null;
    }
    const body = [m.cameraMake, m.cameraModel]
      .filter(Boolean)
      .join(' ')
      // "Apple iPhone 13" not "Apple Apple iPhone 13" when the model repeats the make.
      .replace(/^(\S+) \1 /i, '$1 ');
    const settings = [
      m.fNumber ? `ƒ/${m.fNumber}` : null,
      m.exposureTime ? `${m.exposureTime} s` : null,
      m.focalLength ? `${m.focalLength} mm` : null,
      m.iso ? `ISO ${m.iso}` : null,
    ].filter(Boolean);
    return body || settings.length ? { body, lens: m.lens, settings: settings.join(' · ') } : null;
  });

  readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', Validators.maxLength(MEDIA_TITLE_MAX_LENGTH)],
    description: ['', Validators.maxLength(MEDIA_DESCRIPTION_MAX_LENGTH)],
    takenAt: ['', Validators.required],
  });
  /** takenAt as shown when editing started; only sent if the owner changed it. */
  private initialTakenAt = '';

  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly zoomArea = viewChild<ElementRef<HTMLElement>>('zoomArea');
  /** The middle of the zoomed view, as fractions of the photo: kept when moving to the next item. */
  private zoomCenter = { x: 0.5, y: 0.5 };
  /** Set when the browser's Back closed the viewer, so it doesn't go back a second time. */
  private poppedByBrowser = false;

  constructor() {
    afterRenderEffect(() => {
      const area = this.zoomArea()?.nativeElement;
      if (area) {
        const { x, y } = this.zoomCenter;
        area.scrollLeft = x * area.scrollWidth - area.clientWidth / 2;
        area.scrollTop = y * area.scrollHeight - area.clientHeight / 2;
      }
    });
    // toObservable needs the injection context; it emits once inputs are set.
    toObservable(computed(() => ({ id: this.mediaId(), reloads: this.reloads() })))
      .pipe(
        switchMap(({ id }) =>
          this.mediaService.getMedia(id).pipe(
            map((media): Load => ({ kind: 'loaded', media })),
            catchError((err) => {
              if (err?.status === 423) {
                this.sensitive.lock(); // the server says the unlock is over
                return of<Load>({ kind: 'locked' });
              }
              return of<Load>({
                kind: 'error',
                message:
                  err?.status === 404
                    ? 'This item no longer exists or is no longer shared with you.'
                    : apiErrorMessage(err, 'Failed to load this item.'),
              });
            }),
            startWith<Load>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((state) => {
        this.load.set(state);
        this.imageLoaded.set(false);
        this.original.set('loading');
        this.editing.set(false);
        this.tagError.set(null);
        this.newTag.set('');
        this.actionError.set(null);
        this.ownerChoices.set(null);
        this.confirmingTrash.set(false);
      });
    this.sensitive.changes.pipe(takeUntilDestroyed()).subscribe((unlocked) => {
      if (unlocked && this.load().kind === 'locked') {
        this.reloads.update((n) => n + 1);
      }
    });
  }

  /** Asks for the PIN; the item then loads by itself. */
  unlock(): void {
    this.sensitive.whenUnlocked(() => {});
  }

  setSensitive(media: MediaDetail, sensitive: boolean): void {
    const save = () => {
      this.markingSensitive.set(true);
      this.actionError.set(null);
      this.mediaService.setSensitive([media.id], sensitive).subscribe({
        next: () => {
          this.markingSensitive.set(false);
          this.loaded({ ...media, sensitive });
        },
        error: (err) => {
          this.markingSensitive.set(false);
          this.actionError.set(apiErrorMessage(err, 'Failed to change this item.'));
        },
      });
    };
    if (sensitive) {
      this.sensitive.whenPinSet(save);
    } else {
      this.sensitive.whenUnlocked(save);
    }
  }

  ngOnInit(): void {
    queueMicrotask(() => this.closeButton()?.nativeElement.focus());
    // The page behind must not scroll while the viewer covers it.
    document.body.classList.add('overflow-hidden');
    // An entry of its own in the history, so Back (or a phone's back gesture) closes the viewer instead of
    // leaving the page. Same URL: the router ignores it.
    history.pushState({ ...history.state, photoViewer: true }, '');
    this.destroyRef.onDestroy(() => {
      document.body.classList.remove('overflow-hidden');
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      // Closed another way (button, Escape, trash): drop the entry, unless the page has navigated since.
      if (!this.poppedByBrowser && history.state?.photoViewer) {
        history.back();
      }
    });
  }

  @HostListener('window:popstate')
  onBack(): void {
    this.poppedByBrowser = true;
    this.closed.emit();
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    // Leaving the browser's full screen (Escape, swipe) leaves ours too.
    if (!document.fullscreenElement) {
      this.immersive.set(false);
    }
  }

  toggleFullscreen(): void {
    if (this.immersive()) {
      this.immersive.set(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      return;
    }
    this.immersive.set(true);
    // iPhones have no element full screen: the page's own (photo only, panel hidden) still applies.
    const stage = this.stage()?.nativeElement;
    if (stage?.requestFullscreen) {
      void stage.requestFullscreen().catch(() => {});
    }
  }

  toggleZoom(): void {
    this.zoomCenter = { x: 0.5, y: 0.5 };
    this.zoomed.update((on) => !on);
  }

  onZoomScroll(area: HTMLElement): void {
    this.zoomCenter = {
      x: (area.scrollLeft + area.clientWidth / 2) / area.scrollWidth,
      y: (area.scrollTop + area.clientHeight / 2) / area.scrollHeight,
    };
  }

  /** Dragging with a mouse; fingers scroll natively. */
  startDrag(event: PointerEvent, area: HTMLElement): void {
    if (event.pointerType === 'mouse' && event.button === 0) {
      area.setPointerCapture(event.pointerId);
    }
  }

  drag(event: PointerEvent, area: HTMLElement): void {
    if (area.hasPointerCapture(event.pointerId)) {
      area.scrollLeft -= event.movementX;
      area.scrollTop -= event.movementY;
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    // Arrow keys on a focused video seek; they must not switch items.
    if (target && ['INPUT', 'TEXTAREA', 'SELECT', 'VIDEO'].includes(target.tagName)) {
      return;
    }
    if (event.key === 'Escape') {
      if (this.zoomed()) {
        this.zoomed.set(false);
      } else if (this.immersive()) {
        this.toggleFullscreen();
      } else {
        this.closed.emit();
      }
    } else if ((event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.metaKey) {
      this.toggleFullscreen();
    } else if ((event.key === 'z' || event.key === 'Z') && !event.ctrlKey && !event.metaKey) {
      if (this.zoomed() || this.zoom()) {
        this.toggleZoom();
      }
    } else if (event.key === 'ArrowLeft' && this.hasPrev()) {
      event.preventDefault(); // or it would also scroll a zoomed photo
      this.prev.emit();
    } else if (event.key === 'ArrowRight' && this.hasNext()) {
      event.preventDefault();
      this.next.emit();
    }
  }

  startEdit(media: MediaDetail): void {
    this.initialTakenAt = toDateTimeLocal(media.takenAt);
    this.form.reset({
      title: media.title ?? '',
      description: media.description ?? '',
      takenAt: this.initialTakenAt,
    });
    this.formError.set(null);
    this.editing.set(true);
  }

  save(media: MediaDetail): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const request: MediaUpdateRequest = {
      title: v.title.trim() || null,
      description: v.description.trim() || null,
    };
    if (v.takenAt !== this.initialTakenAt) {
      request.takenAt = fromDateTimeLocal(v.takenAt);
    }
    this.saving.set(true);
    this.formError.set(null);
    this.mediaService.updateMedia(media.id, request).subscribe({
      next: (updated) => {
        this.loaded(updated);
        this.editing.set(false);
        this.saving.set(false);
      },
      error: (err) => {
        this.formError.set(applyServerErrors(this.form, err, 'Failed to save the changes.'));
        this.saving.set(false);
      },
    });
  }

  removeTag(media: MediaDetail, tag: Tag): void {
    this.saveTags(
      media,
      media.tags.filter((t) => t.id !== tag.id).map((t) => t.id),
    );
  }

  /** Adds an existing tag by name (case-insensitive), or creates it first. */
  addTag(media: MediaDetail): void {
    const name = this.newTag().trim().replace(/\s+/g, ' ');
    if (!name) {
      return;
    }
    if (media.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
      this.newTag.set('');
      return;
    }
    const existing = this.allTags().find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      this.saveTags(media, [...media.tags.map((t) => t.id), existing.id]);
      return;
    }
    this.tagSaving.set(true);
    this.tagError.set(null);
    this.tagService.createTag({ name }).subscribe({
      next: (tag) => {
        this.tagCreated.emit(tag);
        this.saveTags(media, [...media.tags.map((t) => t.id), tag.id]);
      },
      error: (err) => {
        this.tagError.set(apiErrorMessage(err, 'Failed to create the tag.'));
        this.tagSaving.set(false);
      },
    });
  }

  sharedWith(tag: Tag): string {
    return tag.sharedWith.map((g) => g.name).join(', ');
  }

  /** After "Move to trash?" was confirmed; the library still offers Undo. */
  moveToTrash(media: MediaDetail): void {
    this.confirmingTrash.set(false);
    this.trashing.set(true);
    this.actionError.set(null);
    this.mediaService.trash([media.id]).subscribe({
      next: () => {
        this.trashing.set(false);
        this.trashed.emit(media);
      },
      error: (err) => {
        this.actionError.set(apiErrorMessage(err, 'Failed to delete this item.'));
        this.trashing.set(false);
      },
    });
  }

  chooseOwner(): void {
    this.actionError.set(null);
    this.adminUserService.getUsers().subscribe({
      next: (users) => this.ownerChoices.set(users),
      error: (err) => this.actionError.set(apiErrorMessage(err, 'Failed to load the users.')),
    });
  }

  setOwner(media: MediaDetail, ownerId: number): void {
    if (ownerId === media.owner.id) {
      this.ownerChoices.set(null);
      return;
    }
    this.ownerSaving.set(true);
    this.actionError.set(null);
    this.adminMediaService.setOwner(media.id, ownerId).subscribe({
      next: (updated) => {
        this.loaded(updated);
        this.editing.set(false);
        this.ownerChoices.set(null);
        this.ownerSaving.set(false);
      },
      error: (err) => {
        this.actionError.set(apiErrorMessage(err, 'Failed to change the owner.'));
        this.ownerSaving.set(false);
      },
    });
  }

  private saveTags(media: MediaDetail, tagIds: number[]): void {
    this.tagSaving.set(true);
    this.tagError.set(null);
    this.mediaService.setTags(media.id, { tagIds: [...tagIds].sort((a, b) => a - b) }).subscribe({
      next: (updated) => {
        this.loaded(updated);
        this.newTag.set('');
        this.tagSaving.set(false);
      },
      error: (err) => {
        this.tagError.set(apiErrorMessage(err, 'Failed to update the tags.'));
        this.tagSaving.set(false);
      },
    });
  }

  private loaded(media: MediaDetail): void {
    this.load.set({ kind: 'loaded', media });
    this.changed.emit(media);
  }
}
