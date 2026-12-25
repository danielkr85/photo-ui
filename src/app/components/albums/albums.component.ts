import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ALBUM_TITLE_MAX_LENGTH, AlbumSummary } from '../../models/album.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { AlbumService } from '../../services/album.service';
import { AuthService } from '../../services/auth.service';
import { SensitiveService } from '../../services/sensitive.service';
import { themeById, THEMES } from '../../shared/album-themes';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { newId } from '../../shared/ids';

/** The albums the user made or was given; everyone with a library starts new ones here. */
@Component({
  selector: 'app-albums',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './albums.component.html',
  styleUrl: './albums.component.css',
})
export class AlbumsComponent implements OnInit {
  private readonly albumService = inject(AlbumService);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly themes = THEMES;
  readonly serverError = serverError;
  readonly albums = signal<AlbumSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly creating = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(ALBUM_TITLE_MAX_LENGTH)]],
    theme: [THEMES[0].id],
  });

  constructor() {
    // Covers can be sensitive photos.
    inject(SensitiveService)
      .changes.pipe(takeUntilDestroyed())
      .subscribe(() => this.load());
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.error.set(null);
    this.albumService.getAlbums().subscribe({
      next: (albums) => {
        this.albums.set(albums);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load the albums.'));
        this.loading.set(false);
      },
    });
  }

  openForm(): void {
    this.form.reset();
    this.formError.set(null);
    this.creating.set(true);
  }

  create(): void {
    const { title, theme } = this.form.getRawValue();
    if (this.form.invalid || !title.trim()) {
      this.form.controls.title.setErrors({ required: true });
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.formError.set(null);
    const pages = [
      { id: newId(), background: { ...themeById(theme).page }, transition: null, elements: [] },
    ];
    this.albumService.createAlbum({ title: title.trim(), theme, pages }).subscribe({
      next: (album) => void this.router.navigate(['/albums', album.id, 'edit']),
      error: (err) => {
        this.formError.set(applyServerErrors(this.form, err, 'Failed to create the album.'));
        this.saving.set(false);
      },
    });
  }
}
