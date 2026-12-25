import { Component, input } from '@angular/core';
import { formatDuration } from '../../shared/format';

/**
 * Marks a video on an album page. `hint`: says what a click does, unfolding once when the page appears and again while
 * the video (the surrounding button) is pointed at or has the focus.
 */
@Component({
  selector: 'app-video-badge',
  template: `
    <span class="glass pill">
      <i class="bi bi-play-fill" aria-hidden="true"></i>
      @if (hint()) {
        <span class="more"><span>Watch video</span></span>
      }
      @if (durationMs(); as ms) {
        <span class="length">{{ formatDuration(ms) }}</span>
      }
    </span>
  `,
  styleUrl: './video-badge.component.css',
})
export class VideoBadgeComponent {
  readonly durationMs = input<number | null>(null);
  readonly hint = input(false);
  readonly formatDuration = formatDuration;
}
