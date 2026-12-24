import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { SimilarPhoto } from '../../models/media.model';
import { mediaSummary } from '../../testing/api-fixtures';
import { RelatedMediaComponent } from './related-media.component';

const API = environment.apiUrl;

const photo = (id: string, day: string, tags: SimilarPhoto['tags'] = []) =>
  ({ id, day, tags }) as SimilarPhoto;

describe('RelatedMediaComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RelatedMediaComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function show(photos: SimilarPhoto[]) {
    const fixture = TestBed.createComponent(RelatedMediaComponent);
    fixture.componentRef.setInput('photos', photos);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('offers each day and tag of the group once, and loads page by page', async () => {
    const beach = { id: 5, name: 'Beach' };
    const { fixture, el } = await show([
      photo('a', '2021-06-02', [beach]),
      photo('b', '2021-06-01', [beach]),
    ]);
    expect(fixture.componentInstance.relations().map((r) => r.key)).toEqual([
      'day-2021-06-01',
      'day-2021-06-02',
      'tag-5',
      'near-2021-06-01',
      'near-2021-06-02',
    ]);
    http
      .expectOne(`${API}/media?size=60&from=2021-06-01&to=2021-06-01`)
      .flush({ items: [mediaSummary('b')], nextCursor: null });
    await fixture.whenStable();
    expect(el.textContent).toContain('Nothing besides the photos of this group');

    fixture.componentInstance.choice.set('tag-5');
    await fixture.whenStable();
    http
      .expectOne(`${API}/media?size=60&tags=5&tagMode=any`)
      .flush({ items: [mediaSummary('x')], nextCursor: 'more' });
    await fixture.whenStable();
    expect(el.querySelector('a')?.getAttribute('href')).toBe('/?tags=5');

    fixture.componentInstance.load();
    http
      .expectOne(`${API}/media?size=60&cursor=more&tags=5&tagMode=any`)
      .flush({ items: [mediaSummary('y')], nextCursor: null });
    await fixture.whenStable();
    expect(el.querySelectorAll('.tile').length).toBe(2);
  });

  it('reaches over month ends for nearby days', async () => {
    const { fixture } = await show([photo('a', '2021-03-01')]);
    http.expectOne(`${API}/media?size=60&from=2021-03-01&to=2021-03-01`).flush({
      items: [],
      nextCursor: null,
    });
    fixture.componentInstance.choice.set('near-2021-03-01');
    await fixture.whenStable();
    http
      .expectOne(`${API}/media?size=60&from=2021-02-26&to=2021-03-04`)
      .flush({ items: [], nextCursor: null });
  });
});
