import { Component, computed, inject, linkedSignal, output, signal } from '@angular/core';
import { Album, AlbumSharing } from '../../models/album.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { AlbumService } from '../../services/album.service';
import { AuthService } from '../../services/auth.service';
import { AlbumEditorStore } from './album-editor.store';
import { AlbumLinksComponent } from './album-links.component';

/** Who sees the album, and deleting it. */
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

  private readonly current = computed(() => this.store.album()?.sharing);
  readonly groupIds = linkedSignal(() => new Set(this.current()?.groups.map((g) => g.id)));
  readonly userIds = linkedSignal(() => new Set(this.current()?.users.map((u) => u.id)));
  readonly changed = computed(
    () =>
      !same(this.groupIds(), this.current()?.groups) ||
      !same(this.userIds(), this.current()?.users),
  );
  /** On the pages, but invisible to people who only have the album. */
  readonly notOpened = computed(
    () =>
      [...this.store.placed()].filter((id) => this.store.items().get(id)?.opened === false).length,
  );
  readonly sensitiveCount = computed(
    () => [...this.store.placed()].filter((id) => this.store.items().get(id)?.sensitive).length,
  );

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
