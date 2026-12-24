import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, Subscription } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  MediaDetail,
  MediaSummary,
  SimilarGroup,
  SimilarPhoto,
  SimilarPhotos,
} from '../../models/media.model';
import { Tag } from '../../models/tag.model';
import { AdminMediaService, MediaService } from '../../services/media.service';
import { SensitiveService } from '../../services/sensitive.service';
import { TagService } from '../../services/tag.service';
import { formatBytes, formatDateTime, toDateTimeLocal } from '../../shared/format';
import { tagColorClass } from '../../shared/tag-color';
import { MediaViewerComponent } from '../media-viewer/media-viewer.component';
import { RelatedMediaComponent } from '../related-media/related-media.component';

/** What the viewer is showing and what it steps through. */
interface Viewing {
  id: string;
  items: { id: string; thumbUrl: string | null; info: string | null }[];
  /** The group's largest width, so zooming shows every copy at the same size; null outside a group. */
  zoomWidth: number | null;
}

/**
 * Admin report of photos that look alike although their files differ (resized or re-compressed copies), side by
 * side, with the ones not worth keeping going to the trash and wrong suggestions discarded for good.
 */
@Component({
  selector: 'app-admin-similar',
  imports: [RouterLink, MediaViewerComponent, RelatedMediaComponent],
  templateUrl: './admin-similar.component.html',
  styleUrl: './admin-similar.component.css',
})
export class AdminSimilarComponent implements OnInit {
  private readonly adminMediaService = inject(AdminMediaService);
  private readonly mediaService = inject(MediaService);
  private readonly tagService = inject(TagService);

  private readonly sensitive = inject(SensitiveService);
  private request: Subscription | null = null;

  readonly levels = [
    { distance: 1, label: 'Nearly identical' },
    { distance: 4, label: 'Very similar' },
    { distance: 8, label: 'Loosely similar' },
  ];
  readonly distance = signal(4);
  /** Listing the discarded suggestions instead of the current ones. */
  readonly showDiscarded = signal(false);
  readonly report = signal<SimilarPhotos | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** Moved to the trash on this page; still shown, greyed out, so it can be undone. */
  readonly trashed = signal<ReadonlySet<string>>(new Set());
  /** Suggestions dealt with: discarded, or with one photo left. */
  readonly handled = computed(
    () =>
      this.report()?.groups.filter((g) => this.moved(g) || this.remaining(g).length < 2).length ??
      0,
  );
  /** The group whose related photos are open (see `key`), and what they are related by. */
  readonly relatedTo = signal<string | null>(null);
  readonly relation = signal<string | null>(null);

  // Viewer
  readonly viewing = signal<Viewing | null>(null);
  readonly viewIndex = computed(() => {
    const v = this.viewing();
    return v ? v.items.findIndex((item) => item.id === v.id) : -1;
  });
  readonly viewCaption = computed(() => {
    const items = this.viewing()?.items ?? [];
    const position = items.length > 1 ? `${this.viewIndex() + 1} of ${items.length}` : null;
    return [position, items[this.viewIndex()]?.info].filter(Boolean).join(' · ') || null;
  });
  /** The last remaining photo of a suggested group can't be deleted: that would lose the picture. */
  readonly viewAllowTrash = computed(() => {
    const id = this.viewing()?.id;
    return !this.report()?.groups.some(
      (g) =>
        g.dismissalId === null && g.photos.some((p) => p.id === id) && this.remaining(g).length < 2,
    );
  });
  /** For the viewer's tag picker; loaded when it first opens. */
  readonly tags = signal<Tag[]>([]);
  private tagsLoaded = false;
  private opener: HTMLElement | null = null;
  private readonly related = viewChild(RelatedMediaComponent);

  readonly formatBytes = formatBytes;
  readonly formatDateTime = formatDateTime;
  readonly tagColorClass = tagColorClass;

  constructor() {
    // Locked or unlocked: what was loaded shows too much or too little.
    this.sensitive.changes.pipe(takeUntilDestroyed()).subscribe(() => {
      this.report.set(null);
      this.viewing.update(
        (v) => v && { ...v, items: v.items.map((item) => ({ ...item, thumbUrl: null })) },
      );
      this.load();
    });
  }

  /** Asks for the PIN; the report then loads again. */
  unlock(): void {
    this.sensitive.whenUnlocked(() => {});
  }

  ngOnInit(): void {
    this.load();
  }

  setDistance(distance: number): void {
    this.distance.set(distance);
    this.load();
  }

  setShowDiscarded(discarded: boolean): void {
    if (discarded !== this.showDiscarded()) {
      this.showDiscarded.set(discarded);
      this.load();
    }
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.request?.unsubscribe();
    const request = this.showDiscarded()
      ? this.adminMediaService.getDismissedSimilar()
      : this.adminMediaService.getSimilar(this.distance());
    this.request = request.subscribe({
      next: (report) => {
        this.report.set(report);
        this.trashed.set(new Set());
        this.loading.set(false);
      },
      error: (err) => {
        this.report.set(null);
        this.error.set(apiErrorMessage(err, 'Failed to compare the photos.'));
        this.loading.set(false);
      },
    });
  }

  name(photo: SimilarPhoto): string {
    return photo.title ?? photo.originalFilename ?? 'Sensitive photo';
  }

  /** "JPEG" for "image/jpeg", "CANON-CR2" for "image/x-canon-cr2". */
  fileType(photo: SimilarPhoto): string {
    return photo.mimeType.replace(/^.*\/(x-)?/, '').toUpperCase();
  }

  /** Identifies a group on this page: no photo is in two suggestions, but it can be in two discarded ones. */
  key(index: number, group: SimilarGroup): string {
    return this.showDiscarded() ? `discarded-${index}` : group.mediaIds[0];
  }

  /** Discarded here while listing suggestions, or brought back while listing discarded ones. */
  moved(group: SimilarGroup): boolean {
    return (group.dismissalId !== null) !== this.showDiscarded();
  }

  remaining(group: SimilarGroup): SimilarPhoto[] {
    return group.photos.filter((p) => !this.trashed().has(p.id));
  }

  /** The last remaining photo of a group can't be deleted here: that would lose the picture. */
  canTrash(group: SimilarGroup): boolean {
    return this.remaining(group).length > 1;
  }

  /** Not while some are covered: nobody should delete what they can't see along with the rest. */
  canKeepOnly(group: SimilarGroup): boolean {
    return this.canTrash(group) && !this.remaining(group).some((p) => p.locked);
  }

  keepOnly(group: SimilarGroup, photo: SimilarPhoto): void {
    this.setTrashed(
      this.remaining(group)
        .map((p) => p.id)
        .filter((id) => id !== photo.id),
      true,
    );
  }

  trashedIn(group: SimilarGroup): string[] {
    return group.photos.map((p) => p.id).filter((id) => this.trashed().has(id));
  }

  setTrashed(ids: string[], trash: boolean): void {
    this.change(
      trash ? this.mediaService.trash(ids) : this.mediaService.restore(ids),
      () => this.markTrashed(ids, trash),
      trash ? 'Failed to delete.' : 'Failed to restore.',
    );
  }

  /** These photos (without the ones in the trash) are never suggested together again. */
  discard(group: SimilarGroup): void {
    const ids = group.mediaIds.filter((id) => !this.trashed().has(id));
    this.change(
      this.adminMediaService.dismissSimilar(ids),
      ({ id }) => this.replaceGroup(group, { ...group, dismissalId: id }),
      'Failed to discard this suggestion.',
    );
  }

  bringBack(group: SimilarGroup): void {
    this.change(
      this.adminMediaService.undismissSimilar(group.dismissalId!),
      () => this.replaceGroup(group, { ...group, dismissalId: null }),
      'Failed to bring this suggestion back.',
    );
  }

  toggleRelated(key: string): void {
    this.relatedTo.update((current) => (current === key ? null : key));
    this.relation.set(null);
  }

  // --- viewer ---

  view(group: SimilarGroup, photo: SimilarPhoto): void {
    this.openViewer({
      id: photo.id,
      items: this.remaining(group).map((p) => ({
        id: p.id,
        thumbUrl: p.thumbUrl,
        info: `${p.width} × ${p.height} · ${this.fileType(p)} · ${formatBytes(p.sizeBytes)}`,
      })),
      zoomWidth: Math.max(...group.photos.map((p) => p.width ?? 0)) || null,
    });
  }

  viewRelated({ id, items }: { id: string; items: MediaSummary[] }): void {
    this.openViewer({
      id,
      items: items.map((item) => ({ id: item.id, thumbUrl: item.thumbUrl, info: null })),
      zoomWidth: null,
    });
  }

  private openViewer(viewing: Viewing): void {
    this.opener = document.activeElement as HTMLElement | null;
    this.viewing.set(viewing);
    if (!this.tagsLoaded) {
      this.tagsLoaded = true;
      this.tagService.getTags().subscribe({
        next: (tags) => this.tags.set(tags),
        error: () => (this.tagsLoaded = false), // only the picker's suggestions; the next opening retries
      });
    }
  }

  closeViewer(): void {
    this.viewing.set(null);
    this.opener?.focus();
  }

  step(delta: number): void {
    const next = this.viewing()?.items[this.viewIndex() + delta];
    if (next) {
      this.viewing.update((v) => v && { ...v, id: next.id });
    }
  }

  /** Deleted in the viewer: shows the next one, or the previous one at the end. */
  onTrashed(media: MediaDetail): void {
    this.markTrashed([media.id], true);
    const items = this.viewing()?.items ?? [];
    const index = items.findIndex((item) => item.id === media.id);
    const neighbour = items[index + 1] ?? items[index - 1];
    if (neighbour) {
      this.viewing.update(
        (v) => v && { ...v, id: neighbour.id, items: items.filter((item) => item.id !== media.id) },
      );
    } else {
      this.closeViewer();
    }
  }

  onTagCreated(tag: Tag): void {
    this.tags.update((tags) => [...tags, tag].sort((a, b) => a.name.localeCompare(b.name)));
  }

  /** Edited in the viewer. Marking an item as sensitive covers it at once, unless they are unlocked. */
  onChanged(media: MediaDetail): void {
    const locked = media.sensitive && !this.sensitive.unlocked();
    this.report.update(
      (report) =>
        report && {
          ...report,
          groups: report.groups.map((group) => ({
            ...group,
            photos: group.photos.map((p) =>
              p.id === media.id
                ? {
                    ...p,
                    locked,
                    title: locked ? null : media.title,
                    originalFilename: locked ? null : media.originalFilename,
                    thumbUrl: locked ? null : media.thumbUrl,
                    tags: locked ? [] : media.tags.map(({ id, name }) => ({ id, name })),
                    takenAt: media.takenAt,
                    day:
                      media.takenAt === p.takenAt
                        ? p.day
                        : toDateTimeLocal(media.takenAt).slice(0, 10),
                    ownerId: media.owner.id,
                    ownerName: media.owner.displayName,
                  }
                : p,
            ),
          })),
        },
    );
    this.viewing.update(
      (v) =>
        v && {
          ...v,
          items: v.items.map((item) =>
            item.id === media.id ? { ...item, thumbUrl: locked ? null : media.thumbUrl } : item,
          ),
        },
    );
    this.related()?.update(media);
  }

  private markTrashed(ids: string[], trash: boolean): void {
    this.trashed.update((current) => {
      const next = new Set(current);
      ids.forEach((id) => (trash ? next.add(id) : next.delete(id)));
      return next;
    });
  }

  private replaceGroup(group: SimilarGroup, replacement: SimilarGroup): void {
    this.report.update(
      (report) =>
        report && {
          ...report,
          groups: report.groups.map((g) => (g === group ? replacement : g)),
        },
    );
  }

  private change<T>(request: Observable<T>, done: (result: T) => void, failure: string): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: (result) => {
        done(result);
        this.busy.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, failure));
        this.busy.set(false);
      },
    });
  }
}
