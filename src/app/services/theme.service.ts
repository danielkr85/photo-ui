import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'auto';
export type Theme = 'light' | 'dark';
export type Palette = 'sunset' | 'ocean' | 'meadow';

// public/theme-init.js applies both choices before Angular starts (no flash): keep it in step with these.
export const THEME_STORAGE_KEY = 'photos-theme';
export const PALETTE_STORAGE_KEY = 'photos-palette';

/**
 * Two independent choices, applied as attributes on `<html>`: brightness (light / dark / follow the system, Bootstrap's
 * `data-bs-theme`) and colour palette (`data-palette`, styled in themes.css). Both are per-device display preferences,
 * so they live in localStorage (they are not account data and hold nothing sensitive).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly media = window.matchMedia?.('(prefers-color-scheme: dark)');
  private readonly systemDark = signal(this.media?.matches ?? false);

  readonly preference = signal<ThemePreference>(readStoredPreference());

  readonly palette = signal<Palette>(readStoredPalette());

  /** The brightness actually shown. */
  readonly theme = computed<Theme>(() => {
    const pref = this.preference();
    return pref === 'auto' ? (this.systemDark() ? 'dark' : 'light') : pref;
  });

  constructor() {
    const onSystemChange = (e: MediaQueryListEvent) => {
      this.systemDark.set(e.matches);
      this.apply();
    };
    this.media?.addEventListener('change', onSystemChange);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener('change', onSystemChange));
    this.apply();
  }

  setPreference(pref: ThemePreference): void {
    this.preference.set(pref);
    try {
      if (pref === 'auto') {
        localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        localStorage.setItem(THEME_STORAGE_KEY, pref);
      }
    } catch {
      // Storage blocked (private mode): the choice still applies until the page reloads.
    }
    this.apply();
  }

  setPalette(palette: Palette): void {
    this.palette.set(palette);
    try {
      localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch {
      // Storage blocked (private mode): the choice still applies until the page reloads.
    }
    this.apply();
  }

  private apply(): void {
    document.documentElement.setAttribute('data-bs-theme', this.theme());
    document.documentElement.setAttribute('data-palette', this.palette());
  }
}

function readStoredPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'auto';
  } catch {
    return 'auto';
  }
}

function readStoredPalette(): Palette {
  try {
    const stored = localStorage.getItem(PALETTE_STORAGE_KEY);
    return stored === 'ocean' || stored === 'meadow' ? stored : 'sunset';
  } catch {
    return 'sunset';
  }
}
