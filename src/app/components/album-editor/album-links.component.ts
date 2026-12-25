import { DatePipe } from '@angular/common';
import { Component, computed, inject, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Album } from '../../models/album.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { linkAddress, SignInLink, User } from '../../models/user.model';
import { AlbumService } from '../../services/album.service';
import { AdminUserService } from '../../services/user.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { AlbumEditorStore } from './album-editor.store';

const NAME_MAX_LENGTH = 100;

/** Personal links, admins only: people open the album with one, without a password or Google account. */
@Component({
  selector: 'app-album-links',
  imports: [DatePipe, ReactiveFormsModule],
  templateUrl: './album-links.component.html',
})
export class AlbumLinksComponent {
  private readonly albumService = inject(AlbumService);
  private readonly userService = inject(AdminUserService);
  private readonly store = inject(AlbumEditorStore);
  /** The album is now also shared with someone new. */
  readonly added = output<{ album: Album; userId: number }>();

  readonly serverError = serverError;
  readonly canShare = typeof navigator.share === 'function';
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** The link to send now. The server doesn't show it again. */
  readonly made = signal<{ name: string; address: string; expiresAt: string } | null>(null);
  readonly copied = signal(false);
  /** Waiting for a second click, because the person's current link stops working. */
  readonly confirming = signal<{ id: number; what: 'replace' | 'cancel' } | null>(null);

  private readonly users = signal<User[]>([]);
  /** Albums-only people the album is shared with by name: the only ones a link is for. */
  readonly people = computed(() => {
    const shared = new Set(this.store.album()?.sharing?.users.map((u) => u.id));
    return this.users()
      .filter((u) => u.role === 'ALBUM_VIEWER' && u.enabled && shared.has(u.id))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  });

  readonly form = inject(FormBuilder).nonNullable.group({
    displayName: ['', [Validators.required, Validators.maxLength(NAME_MAX_LENGTH)]],
  });

  constructor() {
    this.loadUsers();
  }

  add(): void {
    const displayName = this.form.getRawValue().displayName.trim();
    if (this.form.invalid || !displayName) {
      this.form.markAllAsTouched();
      return;
    }
    this.start();
    this.albumService.addGuest(this.store.album()!.id, displayName).subscribe({
      next: ({ album, link }) => {
        this.form.reset();
        this.show(displayName, link);
        this.added.emit({ album, userId: link.userId });
        this.loadUsers();
      },
      error: (err) => {
        this.error.set(applyServerErrors(this.form, err, 'The link could not be created.'));
        this.busy.set(false);
      },
    });
  }

  newLink(user: User): void {
    this.start();
    this.userService.createLink(user.id).subscribe({
      next: (link) => {
        this.show(user.displayName, link);
        this.setExpiry(user.id, link.expiresAt);
      },
      error: (err) => this.fail(err, 'The link could not be created.'),
    });
  }

  cancelLink(user: User): void {
    this.start();
    this.userService.cancelLink(user.id).subscribe({
      next: () => {
        this.setExpiry(user.id, null);
        this.made.set(null);
        this.busy.set(false);
      },
      error: (err) => this.fail(err, 'The link could not be cancelled.'),
    });
  }

  async copy(field: HTMLInputElement): Promise<void> {
    try {
      await navigator.clipboard.writeText(field.value);
      this.copied.set(true);
    } catch {
      field.select(); // not allowed here: ready for Ctrl+C
    }
  }

  share(address: string): void {
    // Rejects when the person closes the share sheet, which is fine.
    navigator.share({ title: this.store.album()!.title, url: address }).catch(() => undefined);
  }

  private start(): void {
    this.busy.set(true);
    this.error.set(null);
    this.confirming.set(null);
  }

  private show(name: string, link: SignInLink): void {
    const address = linkAddress(this.store.album()!.id, link);
    this.made.set({ name, address, expiresAt: link.expiresAt });
    this.copied.set(false);
    this.busy.set(false);
  }

  private fail(err: unknown, fallback: string): void {
    this.error.set(apiErrorMessage(err, fallback));
    this.busy.set(false);
  }

  private setExpiry(id: number, linkExpiresAt: string | null): void {
    this.users.update((all) => all.map((u) => (u.id === id ? { ...u, linkExpiresAt } : u)));
  }

  private loadUsers(): void {
    this.userService.getUsers().subscribe({
      next: (users) => this.users.set(users),
      error: (err) => this.error.set(apiErrorMessage(err, 'Failed to load the personal links.')),
    });
  }
}
