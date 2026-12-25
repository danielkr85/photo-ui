import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../environments/environment';
import { UserRole } from '../../models/auth.model';
import { AuthService } from '../../services/auth.service';
import { flushMicrotasks, TEST_USER, tokens } from '../../testing/auth-fixtures';
import { OpenLinkComponent } from './open-link.component';

const LINK = `${environment.apiUrl}/auth/link`;

describe('OpenLinkComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'open/:albumId', component: OpenLinkComponent },
          { path: 'albums/:id', children: [] },
          { path: 'login', children: [] },
        ]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const as = (role: UserRole) => tokens('access', undefined, { ...TEST_USER, role });
  const url = () => TestBed.inject(Router).url;

  function signedInAs(role: UserRole) {
    TestBed.inject(AuthService).login({ email: 'me@example.com', password: 'x' }).subscribe();
    http.expectOne(`${environment.apiUrl}/auth/login`).flush(as(role));
  }

  async function open(address = '/open/a1#secret') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(address);
    return harness;
  }

  it('signs in with the secret and goes on to the album, leaving no trace of the link', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    const harness = await open();
    expect(harness.routeNativeElement!.textContent).toContain('Opening the album');
    const req = http.expectOne(LINK);
    expect(req.request.method).toBe('POST');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.body).toEqual({ token: 'secret' });
    req.flush(as('ALBUM_VIEWER'));
    await flushMicrotasks();
    expect(TestBed.inject(AuthService).albumsOnly()).toBe(true);
    expect(url()).toBe('/albums/a1');
    expect(navigate).toHaveBeenCalledWith(['/albums', 'a1'], { replaceUrl: true });
  });

  it('keeps the account of people with a library', async () => {
    signedInAs('USER');
    await open();
    await flushMicrotasks();
    http.expectNone(LINK);
    expect(url()).toBe('/albums/a1');
  });

  it('uses the link in place of another albums-only account, or stays with that if the link is over', async () => {
    signedInAs('ALBUM_VIEWER');
    await open();
    http.expectOne(LINK).flush({}, { status: 401, statusText: 'Unauthorized' });
    await flushMicrotasks();
    expect(url()).toBe('/albums/a1');
  });

  it('says when a link is over, and takes a newer one in the same tab', async () => {
    const harness = await open();
    http.expectOne(LINK).flush({}, { status: 401, statusText: 'Unauthorized' });
    harness.detectChanges();
    expect(harness.routeNativeElement!.textContent).toContain("doesn't work any more");
    expect(harness.routeNativeElement!.querySelector('button')).toBeNull();

    await harness.navigateByUrl('/open/a1#newer');
    const req = http.expectOne(LINK);
    expect(req.request.body).toEqual({ token: 'newer' });
    req.flush(as('ALBUM_VIEWER'));
    await flushMicrotasks();
    expect(url()).toBe('/albums/a1');
  });

  it('offers to try again when the server could not be reached', async () => {
    const harness = await open();
    http.expectOne(LINK).error(new ProgressEvent('error'));
    harness.detectChanges();
    harness.routeNativeElement!.querySelector('button')!.click();
    http.expectOne(LINK).flush(as('ALBUM_VIEWER'));
    await flushMicrotasks();
    expect(url()).toBe('/albums/a1');
  });
});
