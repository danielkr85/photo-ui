import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { MediaDetail } from '../../models/media.model';
import { mediaDetail, tag } from '../../testing/api-fixtures';
import { toDateTimeLocal } from '../../shared/format';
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
    expect(el.querySelector('img')?.getAttribute('src')).toContain('preview.webp');
    expect(el.textContent).toContain('Apple iPhone 13');
    expect(el.textContent).toContain('ƒ/1.6 · 1/1124 s · 5.1 mm · ISO 50');
    expect(el.querySelector('a[href*="originals/m1"]')?.textContent).toContain('Download original');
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
});
