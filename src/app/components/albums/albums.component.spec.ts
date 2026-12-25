import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../environments/environment';
import { routes } from '../../app.routes';
import { UserRole } from '../../models/auth.model';
import { AuthService } from '../../services/auth.service';
import { album } from '../../testing/api-fixtures';
import { TEST_USER, tokens } from '../../testing/auth-fixtures';

const API = environment.apiUrl;

describe('AlbumsComponent and who gets where', () => {
  async function setup(role: UserRole, url: string) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes)],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).login({ email: 'me@example.com', password: 'x' }).subscribe();
    http.expectOne(`${API}/auth/login`).flush(tokens('t', 15 * 60_000, { ...TEST_USER, role }));
    const harness = await RouterTestingHarness.create(url);
    return { http, harness, router: TestBed.inject(Router) };
  }

  it('sends albums-only accounts from the library to their albums', async () => {
    const { http, harness, router } = await setup('ALBUM_VIEWER', '/');
    expect(router.url).toBe('/albums');
    http.expectOne(`${API}/albums`).flush([]);
    harness.detectChanges();
    const text = harness.routeNativeElement!.textContent;
    expect(text).toContain('Nobody has shared an album with you yet');
    expect(text).not.toContain('New album');
    for (const url of ['/upload', '/trash', '/albums/a1/edit', '/admin/users']) {
      await router.navigateByUrl(url);
      expect(router.url).toBe('/albums');
    }
    http.verify();
  });

  it('offers a PIN for sensitive photos to users, not to albums-only accounts', async () => {
    const { harness } = await setup('ALBUM_VIEWER', '/profile');
    expect(harness.routeNativeElement!.textContent).toContain('Albums only');
    expect(harness.routeNativeElement!.textContent).not.toContain('PIN');
    TestBed.resetTestingModule();
    const user = await setup('USER', '/profile');
    expect(user.harness.routeNativeElement!.textContent).toContain('PIN for sensitive photos');
  });

  it('lets users start one with the theme they chose', async () => {
    const { http, harness, router } = await setup('USER', '/albums');
    http.expectOne(`${API}/albums`).flush([]);
    harness.detectChanges();
    const root = harness.routeNativeElement as HTMLElement;
    root.querySelector<HTMLElement>('.btn-primary')!.click();
    harness.detectChanges();
    const title = root.querySelector<HTMLInputElement>('#albumTitle')!;
    title.value = ' Christmas 2026 ';
    title.dispatchEvent(new Event('input'));
    const go = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    root.querySelector<HTMLElement>('button[type=submit]')!.click();
    const create = http.expectOne(`${API}/albums`);
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({
      title: 'Christmas 2026',
      theme: 'christmas',
      pages: [
        {
          id: expect.stringMatching(/^[A-Za-z0-9-]{1,40}$/),
          background: { color: '#0b5d3b', pattern: 'snow', animation: null },
          transition: null,
          elements: [],
        },
      ],
    });
    create.flush(album('new'));
    expect(go).toHaveBeenCalledWith(['/albums', 'new', 'edit']);
    http.verify();
  });
});
