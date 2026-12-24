import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { mediaSummary } from '../../testing/api-fixtures';
import { signIn, unlock } from '../../testing/sensitive-fixtures';
import { TrashComponent } from './trash.component';

const API = environment.apiUrl;
const DAY = 24 * 60 * 60 * 1000;

describe('TrashComponent', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [TrashComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(TrashComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    return { fixture, http, component: fixture.componentInstance };
  }

  it('lists trashed items with the time left and restores the selected ones', async () => {
    const { fixture, http, component } = setup();
    const inDays = (days: number) => new Date(Date.now() + days * DAY + 60_000).toISOString();
    http.expectOne(`${API}/media?size=60&trash=true`).flush({
      items: [
        mediaSummary('a', { purgeAt: inDays(12) }),
        mediaSummary('b', { purgeAt: inDays(1) }),
        mediaSummary('c', { purgeAt: inDays(0), mine: false }),
      ],
      nextCursor: null,
    });
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('12 days left');
    expect(text).toContain('1 day left');
    expect(text).toContain('Removed today');

    component.toggle('a');
    component.toggle('b');
    component.toggle('b');
    component.restore();
    const req = http.expectOne(`${API}/media/bulk/restore`);
    expect(req.request.body).toEqual({ mediaIds: ['a'] });
    req.flush({ updated: 1 });
    expect(component.items().map((i) => i.id)).toEqual(['b', 'c']);
    expect(component.message()).toBe('1 item restored to the library.');
    http.verify();
  });

  it('says when it is empty', async () => {
    const { fixture, http } = setup();
    http.expectOne(`${API}/media?size=60&trash=true`).flush({ items: [], nextCursor: null });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('The trash is empty');
  });

  it('covers sensitive items until they are unlocked', async () => {
    const { fixture, http } = setup();
    signIn();
    const purgeAt = new Date(Date.now() + 5 * DAY).toISOString();
    http.expectOne(`${API}/media?size=60&trash=true`).flush({
      items: [mediaSummary('a', { purgeAt, sensitive: true, locked: true, thumbUrl: null })],
      nextCursor: null,
    });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.bi-lock-fill')).not.toBeNull();
    expect(el.textContent).toContain('Unlock sensitive');
    unlock();
    await fixture.whenStable();
    http
      .expectOne(`${API}/media?size=60&trash=true`)
      .flush({ items: [mediaSummary('a', { purgeAt, sensitive: true })], nextCursor: null });
    await fixture.whenStable();
    expect(el.querySelector('img')).not.toBeNull();
  });
});
