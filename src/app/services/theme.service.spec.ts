import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { environment } from '../../environments/environment';
import { UserTheme } from '../models/auth.model';
import { TEST_USER, tokens } from '../testing/auth-fixtures';
import { AuthService } from './auth.service';
import {
  PALETTE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  THEME_USER_STORAGE_KEY,
  ThemeService,
} from './theme.service';

const SAVE = `${environment.apiUrl}/users/me/theme`;

describe('ThemeService', () => {
  const html = document.documentElement;
  const shown = () => [html.getAttribute('data-palette'), html.getAttribute('data-bs-theme')];

  beforeEach(() => {
    localStorage.clear();
    html.removeAttribute('data-bs-theme');
    html.removeAttribute('data-palette');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    localStorage.clear();
  });

  function signIn(theme: UserTheme | null, id = 1): void {
    TestBed.inject(AuthService).login({ email: 'me@example.com', password: 'x' }).subscribe();
    TestBed.inject(HttpTestingController)
      .expectOne(`${environment.apiUrl}/auth/login`)
      .flush(tokens('a', undefined, { ...TEST_USER, id, theme }));
    TestBed.tick();
  }

  const expectSave = () => TestBed.inject(HttpTestingController).expectOne(SAVE);

  describe('signed out', () => {
    it('follows the system by default (light when the system has no preference)', () => {
      const service = TestBed.inject(ThemeService);
      expect(service.preference()).toBe('auto');
      expect(service.theme()).toBe('light');
      expect(shown()).toEqual(['sunset', 'light']);
    });

    it('starts with what this device showed last', () => {
      localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      localStorage.setItem(PALETTE_STORAGE_KEY, 'meadow');
      const service = TestBed.inject(ThemeService);
      expect(service.preference()).toBe('dark');
      expect(service.palette()).toBe('meadow');
      expect(shown()).toEqual(['meadow', 'dark']);
    });

    it('ignores unknown saved values', () => {
      localStorage.setItem(THEME_STORAGE_KEY, 'purple');
      localStorage.setItem(PALETTE_STORAGE_KEY, 'purple');
      expect(TestBed.inject(ThemeService).preference()).toBe('auto');
      expect(shown()).toEqual(['sunset', 'light']);
    });
  });

  it('shows what the account remembers, on a device that showed something else', () => {
    localStorage.setItem(PALETTE_STORAGE_KEY, 'meadow');
    const service = TestBed.inject(ThemeService);
    signIn({ palette: 'ocean', brightness: 'dark' });
    expect(shown()).toEqual(['ocean', 'dark']);
    expect(service.preference()).toBe('dark');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('ocean');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('applies a choice at once and saves both parts with the account', () => {
    const service = TestBed.inject(ThemeService);
    signIn({ palette: 'ocean', brightness: 'dark' });

    service.setPreference('auto');
    expect(shown()).toEqual(['ocean', 'light']);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    const outdated = expectSave();

    service.setPalette('sunset');
    service.setPalette('meadow');
    expect(shown()).toEqual(['meadow', 'light']);
    // Not at the same time (nothing else is sent yet): the server could finish with the older one.
    TestBed.inject(HttpTestingController).verify();
    outdated.flush({ ...TEST_USER, theme: { palette: 'ocean', brightness: 'auto' } });
    TestBed.tick();
    expect(shown()).toEqual(['meadow', 'light']);
    const save = expectSave();
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({ palette: 'meadow', brightness: 'auto' });
    const theme = { palette: 'meadow', brightness: 'auto' };
    save.flush({ ...TEST_USER, theme });
    TestBed.tick();
    expect(TestBed.inject(AuthService).user()!.theme).toEqual(theme);
    expect(shown()).toEqual(['meadow', 'light']);
  });

  it('keeps a choice that could not be saved, and sends it again when the session renews', () => {
    const service = TestBed.inject(ThemeService);
    signIn({ palette: 'sunset', brightness: 'light' });
    service.setPalette('ocean');
    expectSave().flush(null, { status: 503, statusText: 'Unavailable' });
    signIn({ palette: 'sunset', brightness: 'light' });
    expect(shown()).toEqual(['ocean', 'light']);
    expect(expectSave().request.body).toEqual({ palette: 'ocean', brightness: 'light' });
  });

  it('takes over a choice this device had before accounts remembered it', () => {
    localStorage.setItem(PALETTE_STORAGE_KEY, 'ocean');
    TestBed.inject(ThemeService);
    signIn(null);
    expect(expectSave().request.body).toEqual({ palette: 'ocean', brightness: 'auto' });
  });

  it("doesn't take the default for a choice", () => {
    localStorage.setItem(PALETTE_STORAGE_KEY, 'sunset');
    TestBed.inject(ThemeService);
    signIn(null); // verify() finds no request to save it
    expect(shown()).toEqual(['sunset', 'light']);
  });

  it("doesn't hand one person's choices to the next one on the device", () => {
    localStorage.setItem(PALETTE_STORAGE_KEY, 'ocean');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    localStorage.setItem(THEME_USER_STORAGE_KEY, '7');
    TestBed.inject(ThemeService);
    signIn(null);
    expect(shown()).toEqual(['sunset', 'light']);
    expect(localStorage.getItem(THEME_USER_STORAGE_KEY)).toBe('1');
  });

  describe('in an album with its own look', () => {
    const look = { palette: 'meadow', brightness: 'dark' } as const;

    it('shows it until the album is left, and keeps the own choices', async () => {
      const service = TestBed.inject(ThemeService);
      const router = TestBed.inject(Router);
      signIn({ palette: 'ocean', brightness: 'light' });
      await router.navigateByUrl('/albums/a1');
      service.wear('a1', look);
      expect(shown()).toEqual(['meadow', 'dark']);
      expect(service.overridden()).toBe(true);
      expect([service.palette(), service.preference()]).toEqual(['ocean', 'light']);
      expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('ocean');

      await router.navigateByUrl('/albums/a1/edit?page=2');
      expect(shown()).toEqual(['meadow', 'dark']);
      await router.navigateByUrl('/albums');
      expect(shown()).toEqual(['ocean', 'light']);
    });

    it('overrides only the parts the album sets, and nothing unknown', () => {
      const service = TestBed.inject(ThemeService);
      signIn({ palette: 'ocean', brightness: 'dark' });
      service.wear('a1', { palette: 'meadow', brightness: null });
      expect(shown()).toEqual(['meadow', 'dark']);
      service.wear('a1', { palette: 'from-the-future', brightness: null });
      expect(shown()).toEqual(['ocean', 'dark']);
      expect(service.overridden()).toBe(false);
    });

    it('gives way to a choice from the menu for the rest of the visit', async () => {
      const service = TestBed.inject(ThemeService);
      const router = TestBed.inject(Router);
      signIn({ palette: 'ocean', brightness: 'light' });
      await router.navigateByUrl('/albums/a1');
      service.wear('a1', look);
      service.setPalette('ocean');
      expectSave();
      expect(shown()).toEqual(['ocean', 'light']);
      service.wear('a1', { ...look }); // the album loads again
      expect(shown()).toEqual(['ocean', 'light']);

      await router.navigateByUrl('/albums');
      await router.navigateByUrl('/albums/a1');
      service.wear('a1', look);
      expect(shown()).toEqual(['meadow', 'dark']);
    });
  });
});
