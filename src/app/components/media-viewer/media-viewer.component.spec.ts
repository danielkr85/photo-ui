import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { MediaDetail } from '../../models/media.model';
import { mediaDetail, tag } from '../../testing/api-fixtures';
import { toDateTimeLocal } from '../../shared/format';
import { SensitiveService } from '../../services/sensitive.service';
import { signIn, unlock } from '../../testing/sensitive-fixtures';
import { MediaViewerComponent } from './media-viewer.component';

const API = environment.apiUrl;

describe('MediaViewerComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MediaViewerComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open(media: MediaDetail, allTags = [tag(1, 'Beach'), tag(2, 'Family')]) {
    const fixture = TestBed.createComponent(MediaViewerComponent);
    fixture.componentRef.setInput('mediaId', media.id);
    fixture.componentRef.setInput('allTags', allTags);
    fixture.detectChanges();
    http.expectOne(`${API}/media/${media.id}`).flush(media);
    await fixture.whenStable();
    return {
      fixture,
      component: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  it('shows the preview, camera details and a download link', async () => {
    const { el } = await open(mediaDetail('m1'));
    // The thumbnail shows at once; the preview loads over it.
    expect(el.querySelector('img.hero')?.getAttribute('src')).toContain('thumb.webp');
    expect(el.querySelector('img[alt="m1.jpg"], img:not([alt=""])')?.getAttribute('src')).toContain(
      'preview.webp',
    );
    expect(el.textContent).toContain('Apple iPhone 13');
    expect(el.textContent).toContain('ƒ/1.6 · 1/1124 s · 5.1 mm · ISO 50');
    expect(el.querySelector('a[href*="originals/m1"]')?.textContent).toContain('Download original');
  });

  it('zooms to the original, and stays zoomed on the next photo', async () => {
    const { fixture, el } = await open(mediaDetail('m1'));
    const press = async (key: string) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key }));
      await fixture.whenStable();
    };
    fixture.componentRef.setInput('zoomWidth', 5000);
    await press('z');
    const width = () => el.querySelector<HTMLElement>('.zoom-photo')?.style.width;
    expect(width()).toBe('5000px');
    const original = el.querySelector<HTMLImageElement>('.zoom-photo img[src*="originals/m1"]')!;
    expect(original.classList).toContain('invisible');
    original.dispatchEvent(new Event('load'));
    await fixture.whenStable();
    expect(original.classList).not.toContain('invisible');

    // Browsers can't show HEIC: its preview is zoomed instead.
    fixture.componentRef.setInput('mediaId', 'm2');
    await fixture.whenStable();
    http.expectOne(`${API}/media/m2`).flush(mediaDetail('m2', { mimeType: 'image/heic' }));
    await fixture.whenStable();
    expect(el.querySelectorAll('.zoom-photo img').length).toBe(1);
    expect(el.textContent).toContain('Preview only');

    let closed = false;
    fixture.componentInstance.closed.subscribe(() => (closed = true));
    await press('Escape');
    expect(width()).toBeUndefined();
    expect(closed).toBe(false);
  });

  it('hides editing from people who are not the owner', async () => {
    const { el } = await open(
      mediaDetail('m1', {
        mine: false,
        canEdit: false,
        owner: { id: 9, displayName: 'Bob' },
        tags: [tag(2, 'Family', [{ id: 3, name: 'Relatives' }])],
      }),
    );
    expect(el.querySelector('[aria-label="Edit title, description and date"]')).toBeNull();
    expect(el.querySelector('#addTag')).toBeNull();
    expect(el.textContent).toContain('Shared with Relatives');
    expect(el.textContent).toContain('Bob');
  });

  it('saves title and description, sending takenAt only when changed', async () => {
    const media = mediaDetail('m1', { title: 'Old' });
    const { component } = await open(media);
    component.startEdit(media);
    component.form.patchValue({ title: '  Sunset ', description: '  ' });
    component.save(media);
    const req = http.expectOne(`${API}/media/m1`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ title: 'Sunset', description: null });
    req.flush(mediaDetail('m1', { title: 'Sunset' }));

    component.startEdit(media);
    component.form.patchValue({ takenAt: '2019-12-31T23:59' });
    component.save(media);
    const second = http.expectOne(`${API}/media/m1`);
    expect(second.request.body).toEqual({
      title: 'Old',
      description: null,
      takenAt: new Date('2019-12-31T23:59').toISOString(),
    });
    second.flush(media);
    expect(toDateTimeLocal(media.takenAt)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it('adds an existing tag by name, case-insensitively', async () => {
    const media = mediaDetail('m1', { tags: [tag(2, 'Family')] });
    const { component } = await open(media);
    component.newTag.set('  beach ');
    component.addTag(media);
    const req = http.expectOne(`${API}/media/m1/tags`);
    expect(req.request.body).toEqual({ tagIds: [1, 2] });
    req.flush(mediaDetail('m1', { tags: [tag(1, 'Beach'), tag(2, 'Family')] }));
  });

  it('creates a new tag, then puts it on the item', async () => {
    const media = mediaDetail('m1');
    const { component } = await open(media);
    const created: unknown[] = [];
    component.tagCreated.subscribe((t) => created.push(t));
    component.newTag.set('Summer  2024');
    component.addTag(media);
    const create = http.expectOne(`${API}/tags`);
    expect(create.request.body).toEqual({ name: 'Summer 2024' });
    create.flush(tag(5, 'Summer 2024'));
    const set = http.expectOne(`${API}/media/m1/tags`);
    expect(set.request.body).toEqual({ tagIds: [5] });
    set.flush(mediaDetail('m1', { tags: [tag(5, 'Summer 2024')] }));
    expect(created).toEqual([tag(5, 'Summer 2024')]);
  });

  it('removes a tag', async () => {
    const media = mediaDetail('m1', { tags: [tag(1, 'Beach'), tag(2, 'Family')] });
    const { component } = await open(media);
    component.removeTag(media, media.tags[0]);
    const req = http.expectOne(`${API}/media/m1/tags`);
    expect(req.request.body).toEqual({ tagIds: [2] });
    req.flush(mediaDetail('m1', { tags: [tag(2, 'Family')] }));
  });

  it('asks before moving the item to the trash', async () => {
    const { fixture, component, el } = await open(mediaDetail('m1'));
    const trashed = vi.fn();
    component.trashed.subscribe(trashed);
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;

    button('Delete').click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Move this item to the trash?');
    button('Cancel').click();
    await fixture.whenStable();
    expect(el.textContent).not.toContain('Move this item to the trash?');

    button('Delete').click();
    await fixture.whenStable();
    button('Move to trash').click();
    const req = http.expectOne(`${API}/media/bulk/trash`);
    expect(req.request.body).toEqual({ mediaIds: ['m1'] });
    req.flush({ updated: 1 });
    expect(trashed).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
  });

  it('closes on the browser Back, and drops its history entry when closed otherwise', async () => {
    const push = vi.spyOn(history, 'pushState');
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const { fixture, component } = await open(mediaDetail('m1'));
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ photoViewer: true }), '');
    const closed = vi.fn();
    component.closed.subscribe(closed);

    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(closed).toHaveBeenCalled();
    fixture.destroy();
    expect(back).not.toHaveBeenCalled(); // Back already left the entry

    const second = await open(mediaDetail('m2'));
    second.fixture.destroy(); // closed with the button or Escape
    expect(back).toHaveBeenCalledTimes(1);
    push.mockRestore();
    back.mockRestore();
    history.replaceState(null, '');
  });

  it('toggles full screen with F or a tap, and Escape leaves it before closing', async () => {
    const { fixture, component, el } = await open(mediaDetail('m1'));
    const closed = vi.fn();
    component.closed.subscribe(closed);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    await fixture.whenStable();
    expect(el.querySelector('.viewer')!.classList).toContain('immersive');
    expect(el.querySelector('[aria-label="Exit full screen"]')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(el.querySelector('.viewer')!.classList).not.toContain('immersive');
    expect(closed).not.toHaveBeenCalled();

    el.querySelector<HTMLImageElement>('img.photo')!.click();
    expect(component.immersive()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('explains a 404', async () => {
    const fixture = TestBed.createComponent(MediaViewerComponent);
    fixture.componentRef.setInput('mediaId', 'gone');
    fixture.detectChanges();
    http
      .expectOne(`${API}/media/gone`)
      .flush({ message: 'Media not found', status: 404 }, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'no longer shared with you',
    );
  });

  it('covers a sensitive item when the lock comes back on, and loads a locked one once unlocked', async () => {
    signIn();
    unlock();
    const { fixture, el } = await open(mediaDetail('m1', { sensitive: true, title: 'Surprise' }));
    expect(el.textContent).toContain('Surprise');

    TestBed.inject(SensitiveService).lock();
    await fixture.whenStable();
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).not.toContain('Surprise');
    expect(el.textContent).toContain('This item is sensitive');

    fixture.componentRef.setInput('mediaId', 'm2');
    await fixture.whenStable();
    http
      .expectOne(`${API}/media/m2`)
      .flush({ status: 423, message: 'Locked' }, { status: 423, statusText: 'Locked' });
    await fixture.whenStable();
    expect(el.textContent).toContain('This item is sensitive');
    unlock();
    await fixture.whenStable();
    http.expectOne(`${API}/media/m2`).flush(mediaDetail('m2', { sensitive: true }));
    await fixture.whenStable();
    expect(el.querySelector('img')).not.toBeNull();
  });

  it('marks an item as sensitive', async () => {
    signIn();
    const media = mediaDetail('m1');
    const { fixture, component, el } = await open(media);
    component.setSensitive(media, true);
    const req = http.expectOne(`${API}/media/bulk/sensitive`);
    expect(req.request.body).toEqual({ mediaIds: ['m1'], sensitive: true });
    req.flush({ updated: 1 });
    await fixture.whenStable();
    expect(el.textContent).toContain('This item is sensitive');
  });
});
