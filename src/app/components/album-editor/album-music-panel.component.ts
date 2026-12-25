import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AlbumMusic, AlbumSong, SONG_MAX_BYTES } from '../../models/album.model';
import { apiErrorMessage } from '../../models/api-error.model';
import { AlbumMusicService } from '../../services/album-music.service';
import { AlbumService } from '../../services/album.service';
import { TUNES } from '../../shared/album-tunes';
import { formatBytes } from '../../shared/format';
import { AlbumEditorStore } from './album-editor.store';

/** The album's music: none, a built-in carol, or uploaded songs. */
@Component({
  selector: 'app-album-music-panel',
  providers: [AlbumMusicService],
  templateUrl: './album-music-panel.component.html',
})
export class AlbumMusicPanelComponent {
  private readonly albumService = inject(AlbumService);
  private readonly destroyRef = inject(DestroyRef);
  readonly store = inject(AlbumEditorStore);
  readonly player = inject(AlbumMusicService);

  readonly tunes = TUNES;
  readonly formatBytes = formatBytes;
  readonly music = computed<AlbumMusic>(
    () => this.store.content()?.music ?? { kind: 'NONE', tune: null },
  );
  readonly songs = computed<AlbumSong[]>(() => this.store.album()?.songs ?? []);
  /** 0 to 1 while a song is on its way. */
  readonly progress = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  /** The song whose deletion is being confirmed. */
  readonly deleting = signal<string | null>(null);

  choose(kind: AlbumMusic['kind'], tune: string | null = null): void {
    this.store.change((c) => ({ ...c, music: { kind, tune } }));
  }

  listen(music: AlbumMusic): void {
    if (this.isPlaying(music)) {
      this.player.stop();
    } else {
      this.player.play(music, this.songs());
    }
  }

  isPlaying(music: AlbumMusic): boolean {
    return this.player.playing() === (music.kind === 'SONGS' ? 'songs' : music.tune);
  }

  upload(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    const album = this.store.album();
    if (!file || !album) {
      return;
    }
    if (!/\.(mp3|m4a)$/i.test(file.name) || !file.size || file.size > SONG_MAX_BYTES) {
      this.error.set(`Songs must be MP3 or M4A files of at most ${formatBytes(SONG_MAX_BYTES)}.`);
      return;
    }
    this.error.set(null);
    this.progress.set(0);
    this.albumService
      .uploadSong(album.id, file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (event) => {
          if (event.kind === 'progress') {
            this.progress.set(event.done);
          } else {
            this.progress.set(null);
            this.store.updateFacts(event.album);
            this.choose('SONGS');
          }
        },
        error: (err) => {
          this.progress.set(null);
          this.error.set(apiErrorMessage(err, 'The song could not be uploaded.'));
        },
      });
  }

  remove(song: AlbumSong): void {
    this.deleting.set(null);
    this.player.stop();
    this.albumService.deleteSong(this.store.album()!.id, song.id).subscribe({
      next: (album) => {
        this.store.updateFacts(album);
        if (!album.songs.length && this.music().kind === 'SONGS') {
          this.choose('NONE');
        }
      },
      error: (err) => this.error.set(apiErrorMessage(err, 'The song could not be deleted.')),
    });
  }
}
