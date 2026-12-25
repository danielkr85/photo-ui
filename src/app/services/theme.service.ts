import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { finalize, Subscription } from 'rxjs';
import { AlbumSiteTheme } from '../models/album.model';
import { User } from '../models/auth.model';
import { AuthService } from './auth.service';
import { UserService } from './user.service';

export type ThemePreference = 'light' | 'dark' | 'auto';
export type Theme = 'light' | 'dark';
export type Palette = 'sunset' | 'ocean' | 'meadow';

export const PALETTES: readonly { value: Palette; label: string }[] = [
  { value: 'sunset', label: 'Sunset' },
  { value: 'ocean', label: 'Ocean' },
  { value: 'meadow', label: 'Meadow' },
];

// public/theme-init.js applies both choices before Angular starts (no flash): keep it in step with these.
export const THEME_STORAGE_KEY = 'photos-theme';
export const PALETTE_STORAGE_KEY = 'photos-palette';
/** Whose choices the two above are (a user id), so the next person on this device doesn't inherit them. */
export const THEME_USER_STORAGE_KEY = 'photos-theme-user';

/**
 * Two independent choices, applied as attributes on `<html>`: brightness (light / dark / follow the system, Bootstrap's
 * `data-bs-theme`) and colour palette (`data-palette`, styled in themes.css). They are saved with the user's account
 * and follow them to every device; localStorage keeps a copy for the moment before the account is known. An open album
 * can bring its own look ({@link wear}), which never changes the user's choices.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly media = window.matchMedia?.('(prefers-color-scheme: dark)');
  private readonly systemDark = signal(this.media?.matches ?? false);

  /** The user's own choices, whatever an album shows. */
  readonly preference = signal<ThemePreference>(toPreference(read(THEME_STORAGE_KEY)));
  readonly palette = signal<Palette>(toPalette(read(PALETTE_STORAGE_KEY)) ?? 'sunset');

  private readonly worn = signal<{ albumId: string; look: AlbumSiteTheme } | null>(null);
  /** The look the user turned down by choosing their own; it stays off until they leave the album. */
  private dismissed: { albumId: string; look: AlbumSiteTheme } | null = null;
  /** An open album decides (part of) what is shown. */
  readonly overridden = computed(() => {
    const look = this.worn()?.look;
    return !!look && !!(toPalette(look.palette) || look.brightness);
  });

  /** The brightness actually shown. */
  readonly theme = computed<Theme>(() => {
    const pref = this.worn()?.look.brightness ?? this.preference();
    return pref === 'auto' ? (this.systemDark() ? 'dark' : 'light') : pref;
  });
  /** The palette actually shown. */
  readonly shownPalette = computed(() => toPalette(this.worn()?.look.palette) ?? this.palette());

  private saving: Subscription | undefined;
  /** The user whose latest choice hasn't reached the server. */
  private unsavedFor: number | null = null;

  constructor() {
    const onSystemChange = (e: MediaQueryListEvent) => {
      this.systemDark.set(e.matches);
      this.apply();
    };
    this.media?.addEventListener('change', onSystemChange);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener('change', onSystemChange));
    this.apply();
    effect(() => {
      const user = this.auth.user();
      if (user) {
        untracked(() => this.adopt(user));
      }
    });
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationEnd) {
          this.leaveAlbums(event.urlAfterRedirects);
        }
      });
  }

  setPreference(pref: ThemePreference): void {
    this.preference.set(pref);
    this.chosen();
  }

  setPalette(palette: Palette): void {
    this.palette.set(palette);
    this.chosen();
  }

  /** Shows the look an album brings along, until the user leaves the album or chooses for themselves. */
  wear(albumId: string, look: AlbumSiteTheme): void {
    const off = this.dismissed;
    const turnedDown =
      off?.albumId === albumId &&
      off.look.palette === look.palette &&
      off.look.brightness === look.brightness;
    if (!turnedDown) {
      this.dismissed = null;
      this.worn.set({ albumId, look });
      this.apply();
    }
  }

  /** Between an album and its editor the look stays on, everywhere else it ends. */
  private leaveAlbums(url: string): void {
    const inside = (albumId: string | undefined) => {
      const path = url.split(/[?#]/)[0];
      return path === `/albums/${albumId}` || path.startsWith(`/albums/${albumId}/`);
    };
    if (this.dismissed && !inside(this.dismissed.albumId)) {
      this.dismissed = null;
    }
    if (this.worn() && !inside(this.worn()?.albumId)) {
      this.worn.set(null);
      this.apply();
    }
  }

  /** The user picked something: that is what they want to see now, also in an album with its own look. */
  private chosen(): void {
    if (this.worn()) {
      this.dismissed = this.worn();
      this.worn.set(null);
    }
    this.store();
    this.apply();
    const user = this.auth.user();
    if (user) {
      this.save(user);
    }
  }

  private save(user: User): void {
    this.unsavedFor = user.id;
    if (this.saving && !this.saving.closed) {
      return; // one at a time, or the server could finish with the older one; the latest follows
    }
    const sent = { palette: this.palette(), brightness: this.preference() };
    this.saving = this.userService
      .setTheme(sent)
      .pipe(
        finalize(() => {
          const now = this.auth.user();
          const newer = this.palette() !== sent.palette || this.preference() !== sent.brightness;
          if (now && newer && this.unsavedFor === now.id) {
            this.saving = undefined;
            this.save(now);
          }
        }),
      )
      .subscribe({
        next: (saved) => {
          if (this.auth.user()?.id !== saved.id) {
            return; // someone else has signed in meanwhile
          }
          if (this.palette() === sent.palette && this.preference() === sent.brightness) {
            this.unsavedFor = null;
          }
          this.auth.updateCurrentUser(saved);
        },
        error: () => {}, // it applies on this device, and is sent again when the session renews
      });
  }

  /** Takes over what the account says, when signing in and whenever the session renews. */
  private adopt(user: User): void {
    if (this.unsavedFor === user.id) {
      if (this.saving?.closed) {
        this.save(user);
      }
      return;
    }
    const owner = read(THEME_USER_STORAGE_KEY);
    const mine = owner === null || owner === String(user.id);
    if (user.theme) {
      this.palette.set(toPalette(user.theme.palette) ?? 'sunset');
      this.preference.set(toPreference(user.theme.brightness));
    } else if (!mine) {
      this.palette.set('sunset');
      this.preference.set('auto');
    } else if (this.palette() !== 'sunset' || this.preference() !== 'auto') {
      this.save(user); // chosen on this device before accounts remembered it
    }
    this.store();
    this.apply();
  }

  private store(): void {
    const user = this.auth.user();
    const preference = this.preference();
    write(THEME_STORAGE_KEY, preference === 'auto' ? null : preference);
    write(PALETTE_STORAGE_KEY, this.palette());
    if (user) {
      write(THEME_USER_STORAGE_KEY, String(user.id));
    }
  }

  private apply(): void {
    const html = document.documentElement;
    const [theme, palette] = [this.theme(), this.shownPalette()];
    const [oldTheme, oldPalette] = [
      html.getAttribute('data-bs-theme'),
      html.getAttribute('data-palette'),
    ];
    if (theme === oldTheme && palette === oldPalette) {
      return;
    }
    // Read when it runs: another change may have come in between.
    const update = () => {
      html.setAttribute('data-bs-theme', this.theme());
      html.setAttribute('data-palette', this.shownPalette());
    };
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!oldPalette || reduced || typeof document.startViewTransition !== 'function') {
      update();
    } else {
      // The colours fade over instead of jumping. Skipped when a photo opens meanwhile; the update runs anyway.
      document.startViewTransition(update).ready.catch(() => undefined);
    }
  }
}

function toPreference(value: string | null): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'auto';
}

/** Null for none, and for one from a newer version. */
function toPalette(value: string | null | undefined): Palette | null {
  return PALETTES.find((p) => p.value === value)?.value ?? null;
}

// Storage can be blocked (private mode): choices then last until the page reloads.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // see above
  }
}
