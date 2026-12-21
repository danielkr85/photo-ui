import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  ParamMap,
  provideRouter,
  Router,
} from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { environment } from '../../../environments/environment';
import { mediaSummary, tag } from '../../testing/api-fixtures';
import { filterFromParams, LibraryComponent } from './library.component';

const API = environment.apiUrl;

describe('LibraryComponent', () => {
  let http: HttpTestingController;
  let params: BehaviorSubject<ParamMap>;

  function setup(query: Record<string, string> = {}) {
    params = new BehaviorSubject(convertToParamMap(query));
    TestBed.configureTestingModule({
      imports: [LibraryComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: params, snapshot: { queryParamMap: params.value } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LibraryComponent);
    fixture.detectChanges();
    http.expectOne(`${API}/tags`).flush([tag(1, 'Beach'), tag(2, 'Family')]);
    http.expectOne(`${API}/media/facets`).flush({ cameras: ['EOS R6', 'Pixel 8'] });
    return {
      fixture,
      navigate,
      component: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  afterEach(() => http?.verify());

  it('reads filters from the URL', () => {
    expect(
      filterFromParams(
        convertToParamMap({ q: 'sea', tags: '2,x,3', tagMode: 'all', owner: 'me', from: 'bad' }),
      ),
    ).toEqual({
      q: 'sea',
      from: undefined,
      to: undefined,
      tags: [2, 3],
      tagMode: 'all',
      owner: 'me',
      untagged: undefined,
    });
    expect(
      filterFromParams(convertToParamMap({ camera: 'Pixel 8', hasLocation: 'true' })),
    ).toMatchObject({ camera: 'Pixel 8', hasLocation: true });
  });

  it('jumps to a month and back', async () => {
    const { fixture, component, el } = setup({ type: 'PHOTO' });
    http.expectOne(`${API}/media?size=60&type=PHOTO`).flush({
      items: [mediaSummary('new')],
      nextCursor: null,
    });
    component.loadTimeline();
    http.expectOne(`${API}/media/timeline?type=PHOTO`).flush([
      { month: '2022-07', count: 2, cursor: 'JUL' },
      { month: '2021-12', count: 5, cursor: 'DEC' },
    ]);
    expect(component.years().map((y) => y.year)).toEqual(['2022', '2021']);

    component.jumpTo(component.years()[1].months[0]);
    http.expectOne(`${API}/media?size=60&cursor=DEC&type=PHOTO`).flush({
      items: [mediaSummary('old')],
      nextCursor: null,
    });
    await fixture.whenStable();
    expect(component.items().map((i) => i.id)).toEqual(['old']);
    expect(el.textContent).toContain('Back to newest');

    component.refresh();
    http.expectOne(`${API}/media?size=60&type=PHOTO`).flush({ items: [], nextCursor: null });
    expect(component.startMonth()).toBeNull();
  });

  it('moves selected items to the trash and can undo it', async () => {
    const { fixture, component, el } = setup();
    http.expectOne(`${API}/media?size=60`).flush({
      items: [mediaSummary('a'), mediaSummary('b'), mediaSummary('c')],
      nextCursor: null,
    });
    component.startSelecting();
    component.toggleSelected(component.items()[0]);
    component.toggleSelected(component.items()[2]);
    component.trashSelected();
    const trash = http.expectOne(`${API}/media/bulk/trash`);
    expect(trash.request.body).toEqual({ mediaIds: ['a', 'c'] });
    trash.flush({ updated: 2 });
    await fixture.whenStable();
    expect(component.items().map((i) => i.id)).toEqual(['b']);
    expect(el.textContent).toContain('2 items moved to the');

    component.undoTrash();
    const restore = http.expectOne(`${API}/media/bulk/restore`);
    expect(restore.request.body).toEqual({ mediaIds: ['a', 'c'] });
    restore.flush({ updated: 2 });
    http.expectOne(`${API}/media?size=60`).flush({ items: [], nextCursor: null });
    expect(component.trashed()).toEqual([]);
  });

  it('loads the first page with the URL filters, groups by day and pages on', async () => {
    const { fixture, component, el } = setup({ tags: '1', owner: 'others' });
    http.expectOne(`${API}/media?size=60&tags=1&tagMode=any&owner=others`).flush({
      items: [
        mediaSummary('a', { takenAt: '2021-06-02T12:00:00Z' }),
        mediaSummary('b', {
          takenAt: '2021-06-01T12:00:00Z',
          status: 'PROCESSING',
          thumbUrl: null,
        }),
      ],
      nextCursor: 'C1',
    });
    await fixture.whenStable();
    expect(el.querySelectorAll('section').length).toBe(2);
    expect(el.querySelector('.cell img')?.getAttribute('src')).toContain('derivatives/a/thumb');
    expect(el.textContent).toContain('Processing');

    component.loadMore();
    http.expectOne(`${API}/media?size=60&cursor=C1&tags=1&tagMode=any&owner=others`).flush({
      items: [mediaSummary('c', { takenAt: '2021-05-01T12:00:00Z' })],
      nextCursor: null,
    });
    await fixture.whenStable();
    expect(component.items().map((i) => i.id)).toEqual(['a', 'b', 'c']);
    component.loadMore(); // last page: no request
  });

  it('puts filter changes in the URL and reloads when it changes', async () => {
    const { fixture, component, navigate } = setup();
    http.expectOne(`${API}/media?size=60`).flush({ items: [], nextCursor: null });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No photos yet');

    component.setFilter({ q: ' sunset ' });
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ q: 'sunset', tags: null }),
        replaceUrl: true,
      }),
    );
    params.next(convertToParamMap({ q: 'sunset' }));
    fixture.detectChanges();
    http.expectOne(`${API}/media?size=60&q=sunset`).flush({ items: [], nextCursor: null });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Nothing matches');
  });

  it('bulk-tags only the selected items the user owns', async () => {
    const { fixture, component } = setup();
    http.expectOne(`${API}/media?size=60`).flush({
      items: [mediaSummary('a'), mediaSummary('b', { mine: false }), mediaSummary('c')],
      nextCursor: null,
    });
    await fixture.whenStable();

    component.startSelecting();
    component.items().forEach((item) => component.toggleSelected(item));
    expect([...component.selected()]).toEqual(['a', 'c']);
    component.bulkTagId.set(2);
    component.bulkTag('add');

    const req = http.expectOne(`${API}/media/bulk/tags`);
    expect(req.request.body).toEqual({ mediaIds: ['a', 'c'], add: [2], remove: [] });
    req.flush({ updated: 2 });
    await fixture.whenStable();
    expect(component.bulkMessage()).toEqual({
      kind: 'success',
      text: 'Added “Family” to 2 items.',
    });
  });

  it('shows a load error with a retry', async () => {
    const { fixture, component, el } = setup();
    http
      .expectOne(`${API}/media?size=60`)
      .flush({ message: 'Database down', status: 500 }, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    expect(el.textContent).toContain('Database down');
    component.retry();
    http.expectOne(`${API}/media?size=60`).flush({ items: [], nextCursor: null });
  });
});
