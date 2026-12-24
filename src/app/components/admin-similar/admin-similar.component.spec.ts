import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { SimilarGroup, SimilarPhoto } from '../../models/media.model';
import { mediaDetail, mediaSummary, tag } from '../../testing/api-fixtures';
import { signIn, unlock } from '../../testing/sensitive-fixtures';
import { AdminSimilarComponent } from './admin-similar.component';

const API = environment.apiUrl;
const DISMISSALS = `${API}/admin/media/similar/dismissals`;

const photo = (id: string, width: number, overrides: Partial<SimilarPhoto> = {}): SimilarPhoto => ({
  locked: false,
  id,
  originalFilename: `${id}.jpg`,
  title: null,
  sizeBytes: width * 100,
  mimeType: 'image/jpeg',
  width,
  height: width,
  takenAt: '2021-06-01T10:15:30Z',
  day: '2021-06-01',
  ownerId: 2,
  ownerName: 'Alice',
  tags: [],
  thumbUrl: `https://bucket.example/${id}`,
  ...overrides,
});

const group = (photos: SimilarPhoto[], dismissalId: number | null = null): SimilarGroup => ({
  dismissalId,
  mediaIds: photos.map((p) => p.id),
  photos,
});

describe('AdminSimilarComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdminSimilarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function show(...groups: SimilarGroup[]) {
    const fixture = TestBed.createComponent(AdminSimilarComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http
      .expectOne(`${API}/admin/media/similar?distance=4`)
      .flush({ totalGroups: groups.length, groups });
    await fixture.whenStable();
    const button = (label: string) =>
      el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    const byText = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text))!;
    return { fixture, el, button, byText };
  }

  it('trashes copies but never the last photo of a group, and can undo', async () => {
    const { fixture, button } = await show(group([photo('big', 4000), photo('small', 800)]));

    button('Delete small.jpg').click();
    const trash = http.expectOne(`${API}/media/bulk/trash`);
    expect(trash.request.body).toEqual({ mediaIds: ['small'] });
    trash.flush({ updated: 1 });
    await fixture.whenStable();
    expect(button('Delete big.jpg').disabled).toBe(true);

    button('Restore small.jpg').click();
    http.expectOne(`${API}/media/bulk/restore`).flush({ updated: 1 });
    await fixture.whenStable();
    expect(button('Delete big.jpg').disabled).toBe(false);
  });

  it('keeps only one photo, and undoes that in one go', async () => {
    const { fixture, button, byText } = await show(
      group([photo('a', 4000), photo('b', 800), photo('c', 400)]),
    );
    button('Keep only b.jpg').click();
    const trash = http.expectOne(`${API}/media/bulk/trash`);
    expect(trash.request.body).toEqual({ mediaIds: ['a', 'c'] });
    trash.flush({ updated: 2 });
    await fixture.whenStable();
    expect(button('Delete b.jpg').disabled).toBe(true);

    byText('Undo all 2').click();
    const restore = http.expectOne(`${API}/media/bulk/restore`);
    expect(restore.request.body).toEqual({ mediaIds: ['a', 'c'] });
    restore.flush({ updated: 2 });
    await fixture.whenStable();
    expect(button('Delete b.jpg').disabled).toBe(false);
  });

  it('does not delete covered photos along with the rest', async () => {
    const { button } = await show(
      group([photo('a', 4000), photo('b', 800, { locked: true, thumbUrl: null })]),
    );
    expect(button('Keep only a.jpg').disabled).toBe(true);
  });

  it('discards a suggestion without its deleted photos, and can undo', async () => {
    const { fixture, el, button, byText } = await show(
      group([photo('a', 4000), photo('b', 800), photo('c', 400)]),
    );
    button('Delete c.jpg').click();
    http.expectOne(`${API}/media/bulk/trash`).flush({ updated: 1 });
    await fixture.whenStable();

    byText('Discard suggestion').click();
    const discard = http.expectOne({ method: 'POST', url: DISMISSALS });
    expect(discard.request.body).toEqual({ mediaIds: ['a', 'b'] });
    discard.flush({ id: 7 });
    await fixture.whenStable();
    expect(el.textContent).toContain('Discarded:');
    expect(el.textContent).toContain('1 of 1 groups on this page done');
    expect(button('View a.jpg')).toBeNull();

    button('Undo for a.jpg').click();
    http.expectOne({ method: 'DELETE', url: `${DISMISSALS}/7` }).flush(null);
    await fixture.whenStable();
    expect(button('View a.jpg')).not.toBeNull();
  });

  it('lists discarded suggestions and lets them come back', async () => {
    const { fixture, el, byText } = await show();
    byText('Discarded').click();
    http
      .expectOne({ method: 'GET', url: DISMISSALS })
      .flush({ totalGroups: 1, groups: [group([photo('a', 4000), photo('b', 800)], 7)] });
    await fixture.whenStable();
    expect(byText('Delete')).toBeUndefined();

    byText('Suggest again').click();
    http.expectOne({ method: 'DELETE', url: `${DISMISSALS}/7` }).flush(null);
    await fixture.whenStable();
    expect(el.textContent).toContain('Will be suggested again');
  });

  it('steps through a group in the viewer, which keeps the last photo too', async () => {
    const { fixture, el, button } = await show(group([photo('a', 4000), photo('b', 800)]));
    button('View a.jpg').click();
    await fixture.whenStable();
    http.expectOne(`${API}/tags`).flush([]);
    http.expectOne(`${API}/media/a`).flush(mediaDetail('a'));
    await fixture.whenStable();
    expect(el.querySelector('.stage-notes')?.textContent).toContain(
      '1 of 2 · 4000 × 4000 · JPEG · 400 kB',
    );

    button('Next').click();
    await fixture.whenStable();
    const b = mediaDetail('b');
    http.expectOne(`${API}/media/b`).flush(b);
    await fixture.whenStable();
    expect(el.querySelector('.stage-notes')?.textContent).toContain('2 of 2 · 800 × 800');

    fixture.componentInstance.onTrashed(b);
    await fixture.whenStable();
    http.expectOne(`${API}/media/a`).flush(mediaDetail('a'));
    await fixture.whenStable();
    expect(el.querySelector('.panel')?.textContent).toContain('last photo of its group');
    expect(el.querySelector('.panel .btn-outline-danger')).toBeNull();
  });

  it('covers a photo marked as sensitive in the viewer at once', async () => {
    signIn();
    const { fixture, el } = await show(group([photo('a', 4000), photo('b', 800)]));
    fixture.componentInstance.onChanged(
      mediaDetail('a', { sensitive: true, tags: [tag(1, 'Beach')] }),
    );
    await fixture.whenStable();
    expect(el.querySelector('img[src="https://bucket.example/a"]')).toBeNull();
    expect(el.textContent).not.toContain('a.jpg');
    expect(el.textContent).not.toContain('Beach');

    unlock();
    await fixture.whenStable();
    http.expectOne(`${API}/admin/media/similar?distance=4`).flush({ totalGroups: 0, groups: [] });
  });

  it('shows related photos and opens them, with Undo for those deleted there', async () => {
    const { fixture, el, button, byText } = await show(group([photo('a', 4000), photo('b', 800)]));
    byText('Related photos').click();
    await fixture.whenStable();
    http
      .expectOne(`${API}/media?size=60&from=2021-06-01&to=2021-06-01`)
      .flush({ items: [mediaSummary('x', { title: 'Picnic' })], nextCursor: null });
    await fixture.whenStable();

    button('Picnic').click();
    await fixture.whenStable();
    http.expectOne(`${API}/tags`).flush([]);
    const x = mediaDetail('x');
    http.expectOne(`${API}/media/x`).flush(x);
    await fixture.whenStable();
    fixture.componentInstance.onTrashed(x);
    await fixture.whenStable();
    expect(el.querySelector('app-media-viewer')).toBeNull();

    button('Restore Picnic').click();
    const restore = http.expectOne(`${API}/media/bulk/restore`);
    expect(restore.request.body).toEqual({ mediaIds: ['x'] });
    restore.flush({ updated: 1 });
    await fixture.whenStable();
    expect(button('Picnic')).not.toBeNull();
  });
});
