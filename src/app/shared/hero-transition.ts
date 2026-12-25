import { ApplicationRef } from '@angular/core';

/**
 * Opens or closes a photo as one motion: its picture on the page and the large one (class `hero`) share the
 * `media-hero` view-transition name, which only one element may hold at a time, and the browser animates between them.
 * Without a picture or view transitions, or with reduced motion, it just switches.
 */
export function heroTransition(
  picture: HTMLElement | null,
  update: () => void,
  direction: 'open' | 'close',
  app: ApplicationRef,
): void {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!picture || reduced || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }
  if (direction === 'open') {
    picture.style.viewTransitionName = 'media-hero';
  }
  const transition = document.startViewTransition(() => {
    if (direction === 'open') {
      picture.style.viewTransitionName = '';
    }
    update();
    app.tick(); // zoneless: render now, so the new state is what gets captured
    if (direction === 'close') {
      picture.style.viewTransitionName = 'media-hero';
    }
  });
  void transition.finished.finally(() => (picture.style.viewTransitionName = ''));
}
