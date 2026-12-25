import { Component, computed, inject, linkedSignal, output, signal } from '@angular/core';
import { Album, AlbumSharing } from '../../models/album.model';
import { MediaType } from '../../models/media.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { AlbumService } from '../../services/album.service';
import { AuthService } from '../../services/auth.service';
import { AlbumEditorStore } from './album-editor.store';
import { AlbumLinksComponent } from './album-links.component';

interface Others {
  key: string;
  ownerName: string;
  opened: boolean;
  ids: string[];
  types: Set<MediaType>;
}

/** Who sees the album and what of it, and deleting it. */
@Component({
  selector: 'app-album-sharing',
  imports: [AlbumLinksComponent],
  templateUrl: './album-sharing.component.html',
})
export class AlbumSharingComponent {
  private readonly albumService = inject(AlbumService);
  readonly store = inject(AlbumEditorStore);
  readonly auth = inject(AuthService);
  readonly deleted = output<void>();

  readonly options = signal<AlbumSharing | null>(null);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  readonly confirming = signal(false);
  readonly opening = signal(false);
  readonly openError = signal<string | null>(null);

  private readonly current = computed(() => this.store.album()?.sharing);
  readonly groupIds = linkedSignal(() => new Set(this.current()?.groups.map((g) => g.id)));
  readonly userIds = linkedSignal(() => new Set(this.current()?.users.map((u) => u.id)));
  readonly changed = computed(
    () =>
      !same(this.groupIds(), this.current()?.groups) ||
      !same(this.userIds(), this.current()?.users),
  );
  private readonly placedItems = computed(() =>
    [...this.store.placed()].flatMap((id) => this.store.items().get(id) ?? []),
  );
  /** Items of someone other than the album's owner, by person and by whether people here see them. */
  readonly others = computed<Others[]>(() => {
    const all = new Map<string, Others>();
    for (const { id, type, opened, ownerName } of this.placedItems()) {
      if (ownerName !== null) {
        const key = `${opened} ${ownerName}`;
        const same = all.get(key) ?? { key, ownerName, opened, ids: [], types: new Set() };
        same.ids.push(id);
        same.types.add(type);
        all.set(key, same);
      }
    }
    return [...all.values()].sort((a, b) => a.ownerName.localeCompare(b.ownerName));
  });
  readonly count = (o: Others) =>
    `${o.ids.length} ${o.types.size > 1 ? 'item' : o.types.has('VIDEO') ? 'video' : 'photo'}${o.ids.length === 1 ? '' : 's'}`;
  readonly sensitiveCount = computed(() => this.placedItems().filter((i) => i.sensitive).length);

  constructor() {
    this.albumService.getSharingOptions().subscribe({
      next: (options) => this.options.set(options),
      error: (err) => this.error.set(apiErrorMessage(err, 'Failed to load groups and people.')),
    });
  }

  toggle(which: 'groupIds' | 'userIds', id: number): void {
    this[which].update((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  /** Someone new came with a personal link: their access is saved already, other ticks may not be yet. */
  guestAdded({ album, userId }: { album: Album; userId: number }): void {
    const groupIds = this.groupIds();
    const userIds = new Set(this.userIds()).add(userId);
    this.store.updateFacts(album);
    this.groupIds.set(groupIds);
    this.userIds.set(userIds);
    const guest = album.sharing!.users.find((u) => u.id === userId)!;
    this.options.update(
      (o) => o && { ...o, users: [...o.users, guest].sort((a, b) => a.name.localeCompare(b.name)) },
    );
  }

  /** Shows someone else's items to everyone here, or hides them again. */
  setOpened(others: Others, opened: boolean): void {
    this.opening.set(true);
    this.openError.set(null);
    const groupIds = this.groupIds();
    const userIds = this.userIds();
    this.albumService.openItems(this.store.album()!.id, others.ids, opened).subscribe({
      next: (album) => {
        this.store.updateFacts(album);
        this.groupIds.set(groupIds); // ticks that aren't saved yet
        this.userIds.set(userIds);
        this.opening.set(false);
      },
      error: (err) => {
        this.openError.set(apiErrorMessage(err, 'That could not be changed.'));
        this.opening.set(false);
      },
    });
  }

  save(): void {
    this.saving.set(true);
    this.error.set(null);
    this.albumService
      .setSharing(this.store.album()!.id, {
        groupIds: [...this.groupIds()],
        userIds: [...this.userIds()],
      })
      .subscribe({
        next: (album) => {
          this.store.updateFacts(album);
          this.saving.set(false);
        },
        error: (err) => {
          this.error.set(apiErrorMessage(err, 'The sharing could not be saved.'));
          this.saving.set(false);
        },
      });
  }

  remove(): void {
    this.albumService.deleteAlbum(this.store.album()!.id).subscribe({
      next: () => this.deleted.emit(),
      error: (err) => this.error.set(apiErrorMessage(err, 'The album could not be deleted.')),
    });
  }
}

function same(ids: Set<number>, saved: { id: number }[] = []): boolean {
  return ids.size === saved.length && saved.every((s) => ids.has(s.id));
}
