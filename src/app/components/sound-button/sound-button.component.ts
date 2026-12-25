import { Component, computed, inject, input } from '@angular/core';
import { AlbumMusicService } from '../../services/album-music.service';

/**
 * The album's speaker: a light speaker on a deep chip. Sound waves leave it in the tempo of the music: a few rings when
 * it starts, then only the waves in the icon; rings go on while the browser waits for a tap. Muted, all is still.
 */
@Component({
  selector: 'app-sound-button',
  template: `
    <button
      type="button"
      class="sound"
      data-sound
      [class]="state()"
      [class.overlay]="overlay()"
      [style.--bar]="music.bar() + 's'"
      [attr.aria-label]="label()"
      [title]="label()"
      (click)="music.toggleMute()"
    >
      <span class="disc" [class.glass]="overlay()">
        @if (!overlay()) {
          <span class="ring"></span>
          <span class="ring second"></span>
        }
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            class="cone"
            d="M3.5 9.7v4.6c0 .6.4 1 1 1h2.7l3.9 3.3c.5.4 1.2.1 1.2-.6V6c0-.7-.7-1-1.2-.6L7.2 8.7H4.5c-.6 0-1 .4-1 1z"
          />
          <path class="wave" d="M15.3 9.2a4 4 0 0 1 0 5.6" />
          <path class="wave second" d="M17.9 6.6a7.6 7.6 0 0 1 0 10.8" />
          <path class="cross" pathLength="1" d="M15.6 9.6l4.8 4.8" />
          <path class="cross second" pathLength="1" d="M20.4 9.6l-4.8 4.8" />
        </svg>
      </span>
      @if (music.waiting() && !overlay()) {
        <span class="small" animate.enter="appear">Tap for sound</span>
      }
    </button>
  `,
  styleUrl: './sound-button.component.css',
})
export class SoundButtonComponent {
  protected readonly music = inject(AlbumMusicService);
  /** Lying on a photo or page: in the glass of the other controls there, and without the rings. */
  readonly overlay = input(false);

  readonly state = computed(() =>
    this.music.waiting() ? 'waiting' : this.music.muted() ? 'muted' : 'playing',
  );
  readonly label = computed(
    () => ({ waiting: 'Tap for sound', muted: 'Unmute', playing: 'Mute' })[this.state()],
  );
}
