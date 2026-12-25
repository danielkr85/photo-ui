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
import { MediaSummary } from '../../models/media.model';
import { mediaDetail, mediaSummary, tag } from '../../testing/api-fixtures';
import { SensitiveService } from '../../services/sensitive.service';
import { signIn, unlock } from '../../testing/sensitive-fixtures';
import { filterFromParams, LibraryComponent } from './library.component';

const API = environment.apiUrl;
const DAYS = `${API}/media/days?days=10&sample=8`;

/** A /media/days page: items grouped by their (UTC) date; count defaults to the number of items. */
function daysPage(
  items: MediaSummary[],
  nextCursor: string | null = null,
  counts: Record<string, number> = {},
) {
  const days: { date: string; count: number; items: MediaSummary[] }[] = [];
  for (const item of items) {
    const date = item.takenAt.slice(0, 10);
    const day = days.find((d) => d.date === date);
    if (day) {
      day.items.push(item);
    } else {
      days.push({ date, count: 0, items: [item] });
    }
  }
  days.forEach((d) => (d.count = counts[d.date] ?? d.items.length));
  return { days, nextCursor };
}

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

  afterEach(() => {
    // Every new list also loads the timeline (for the scrubber); tests that don't look at it answer it here.
    http
      ?.match((r) => r.url === `${API}/media/timeline`)
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush([]));
    http?.verify();
  });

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
    http.expectOne(`${DAYS}&type=PHOTO`).flush(daysPage([mediaSummary('new')]));
    http.expectOne(`${API}/media/timeline?type=PHOTO`).flush([
      { month: '2022-07', count: 2, cursor: '2022-08-01' },
      { month: '2021-12', count: 5, cursor: '2022-01-01' },
    ]);
    expect(component.years().map((y) => y.year)).toEqual(['2022', '2021']);

    component.jumpTo(component.years()[1].months[0]);
    http
      .expectOne(`${DAYS}&cursor=2022-01-01&type=PHOTO`)
      .flush(daysPage([mediaSummary('old', { takenAt: '2021-12-31T12:00:00Z' })]));
    await fixture.whenStable();
    expect(component.items().map((i) => i.id)).toEqual(['old']);
    expect(el.textContent).toContain('Back to newest');

    component.refresh();
    http.expectOne(`${DAYS}&type=PHOTO`).flush(daysPage([]));
    expect(component.startMonth()).toBeNull();
  });

  it('limits the list to a period, keeps all of time on the rail, and leaves the period', async () => {
    const { fixture, component, el, navigate } = setup({ from: '2021-03-01', to: '2021-12-31' });
    http.expectOne((r) => r.url === `${API}/media/days`).flush(daysPage([mediaSummary('a')]));
    const older = { month: '2021-12', count: 5, cursor: '2022-01-01' };
    const newer = { month: '2022-07', count: 2, cursor: '2022-08-01' };
    http.expectOne(`${API}/media/timeline?from=2021-03-01&to=2021-12-31`).flush([older]);
    http.expectOne(`${API}/media/timeline`).flush([newer, older]);
    await fixture.whenStable();
    expect(component.total()).toBe(5);
    expect(component.allMonths()).toEqual([newer, older]);
    expect(component.showScrubber()).toBe(true);

    component.showPeriod({ from: '2022-01-01', to: '2022-07-31' });
    expect(navigate.mock.lastCall![1]!.queryParams).toMatchObject({
      from: '2022-01-01',
      to: '2022-07-31',
    });
    // A month inside the period starts the list there; one outside ends the period.
    component.jumpTo(older);
    http.expectOne((r) => r.params.get('cursor') === '2022-01-01').flush(daysPage([]));
    navigate.mockClear();
    component.jumpTo(newer);
    expect(navigate.mock.lastCall![1]!.queryParams).toMatchObject({ from: null, to: null });
    navigate.mockClear();
    [...el.querySelectorAll('button')].find((b) => b.title === 'Show all dates again')!.click();
    expect(navigate.mock.lastCall![1]!.queryParams).toMatchObject({ from: null, to: null });
  });

  it('moves selected items to the trash and can undo it', async () => {
    const { fixture, component, el } = setup();
    http
      .expectOne(DAYS)
      .flush(daysPage([mediaSummary('a'), mediaSummary('b'), mediaSummary('c')], null, {}));
    component.startSelecting();
    component.toggleSelected(component.items()[0]);
    component.toggleSelected(component.items()[2]);
    await fixture.whenStable();
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
    button('Delete').click(); // asks first
    await fixture.whenStable();
    expect(el.textContent).toContain('Move 2 items to the trash?');
    button('Move to trash').click();
    const trash = http.expectOne(`${API}/media/bulk/trash`);
    expect(trash.request.body).toEqual({ mediaIds: ['a', 'c'] });
    trash.flush({ updated: 2 });
    await fixture.whenStable();
    expect(component.items().map((i) => i.id)).toEqual(['b']);
    expect(component.days()[0].count).toBe(1);
    expect(el.textContent).toContain('2 items moved to the');

    component.undoTrash();
    const restore = http.expectOne(`${API}/media/bulk/restore`);
    expect(restore.request.body).toEqual({ mediaIds: ['a', 'c'] });
    restore.flush({ updated: 2 });
    http.expectOne(DAYS).flush(daysPage([]));
    expect(component.trashed()).toEqual([]);
  });

  it('loads days with the URL filters and pages on by day', async () => {
    const { fixture, component, el } = setup({ tags: '1', owner: 'others' });
    http.expectOne(`${DAYS}&tags=1&tagMode=any&owner=others`).flush(
      daysPage(
        [
          mediaSummary('a', { takenAt: '2021-06-02T12:00:00Z' }),
          mediaSummary('b', {
            takenAt: '2021-06-01T12:00:00Z',
            status: 'PROCESSING',
            thumbUrl: null,
          }),
        ],
        '2021-06-01',
      ),
    );
    await fixture.whenStable();
    expect(el.querySelectorAll('section').length).toBe(2);
    expect(el.querySelector('.cell img')?.getAttribute('src')).toContain('derivatives/a/thumb');
    expect(el.textContent).toContain('Processing');

    component.loadMore();
    http
      .expectOne(`${DAYS}&cursor=2021-06-01&tags=1&tagMode=any&owner=others`)
      .flush(daysPage([mediaSummary('c', { takenAt: '2021-05-01T12:00:00Z' })]));
    await fixture.whenStable();
    expect(component.items().map((i) => i.id)).toEqual(['a', 'b', 'c']);
    component.loadMore(); // no older days: no request
  });

  it('shows a sample of a busy day, then all of it on request, and back', async () => {
    const { fixture, component, el } = setup({ type: 'PHOTO' });
    const at = (n: number) => `2021-06-02T${String(20 - n).padStart(2, '0')}:00:00Z`;
    const sample = [1, 4, 9].map((n) => mediaSummary(`s${n}`, { takenAt: at(n) }));
    http.expectOne(`${DAYS}&type=PHOTO`).flush(daysPage(sample, null, { '2021-06-02': 150 }));
    await fixture.whenStable();
    const more = el.querySelector<HTMLButtonElement>('.cell.more')!;
    expect(more.textContent).toContain('+147');
    expect(more.getAttribute('aria-label')).toContain('Show 147 more');

    more.click();
    const first = Array.from({ length: 100 }, (_, n) => mediaSummary(`d${n}`, { takenAt: at(0) }));
    http
      .expectOne(`${API}/media?size=100&type=PHOTO&from=2021-06-02&to=2021-06-02`)
      .flush({ items: first, nextCursor: 'P2' });
    await fixture.whenStable();
    expect(component.items().length).toBe(100);
    expect(el.querySelector('.cell.more')!.textContent).toContain('+50');

    component.expand(component.days()[0]);
    http
      .expectOne(`${API}/media?size=100&cursor=P2&type=PHOTO&from=2021-06-02&to=2021-06-02`)
      .flush({
        items: Array.from({ length: 50 }, (_, n) => mediaSummary(`e${n}`, { takenAt: at(0) })),
        nextCursor: null,
      });
    await fixture.whenStable();
    expect(component.items().length).toBe(150);
    expect(el.querySelector('.cell.more')).toBeNull();

    component.collapse(component.days()[0]);
    await fixture.whenStable();
    expect(component.items().map((i) => i.id)).toEqual(['s1', 's4', 's9']);
  });

  it('refreshes everything still processing in one request', async () => {
    const { fixture, component } = setup();
    http
      .expectOne(DAYS)
      .flush(
        daysPage([
          mediaSummary('a', { status: 'PROCESSING', thumbUrl: null }),
          mediaSummary('b'),
          mediaSummary('c', { status: 'IMPORTING', thumbUrl: null }),
        ]),
      );
    component['refreshProcessing']();
    http
      .expectOne(`${API}/media/summaries?ids=a,c`)
      .flush([mediaSummary('a'), mediaSummary('c', { status: 'PROCESSING', thumbUrl: null })]);
    await fixture.whenStable();
    expect(component.items().map((i) => i.status)).toEqual(['READY', 'READY', 'PROCESSING']);
    expect(component.items()[0].thumbUrl).toContain('derivatives/a/thumb');
  });

  it('plays a video’s hover clip after the mouse rests on it, and stops when it leaves', async () => {
    const { fixture, el } = setup();
    http.expectOne(DAYS).flush(
      daysPage([
        mediaSummary('v', {
          type: 'VIDEO',
          clipUrl: 'https://bucket.example/derivatives/v/clip.mp4',
        }),
        mediaSummary('p'),
      ]),
    );
    await fixture.whenStable();
    vi.useFakeTimers();
    try {
      const [video, photo] = [...el.querySelectorAll<HTMLElement>('.cell')];
      const enter = (cell: HTMLElement, pointerType: string) =>
        cell.dispatchEvent(new PointerEvent('pointerenter', { pointerType }));
      enter(video, 'touch'); // no hover on touch screens
      enter(photo, 'mouse'); // photos have no clip
      vi.advanceTimersByTime(300);
      fixture.detectChanges();
      expect(el.querySelector('video.clip')).toBeNull();

      enter(video, 'mouse');
      vi.advanceTimersByTime(300);
      fixture.detectChanges();
      expect(el.querySelector('video.clip')?.getAttribute('src')).toContain('clip.mp4');

      video.dispatchEvent(new PointerEvent('pointerleave'));
      fixture.detectChanges();
      expect(el.querySelector('video.clip')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts filter changes in the URL and reloads when it changes', async () => {
    const { fixture, component, navigate } = setup();
    http.expectOne(DAYS).flush(daysPage([]));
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
    http.expectOne(`${DAYS}&q=sunset`).flush(daysPage([]));
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Nothing matches');
  });

  it('bulk-tags only the selected items the user owns', async () => {
    const { fixture, component } = setup();
    http
      .expectOne(DAYS)
      .flush(daysPage([mediaSummary('a'), mediaSummary('b', { mine: false }), mediaSummary('c')]));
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

  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;

  it('selects every result, on screen or not, and tags them in batches', async () => {
    const { fixture, component, el } = setup({ q: 'IMG', type: 'PHOTO' });
    http.expectOne(`${DAYS}&q=IMG&type=PHOTO`).flush(daysPage([mediaSummary('id0')]));
    http
      .expectOne(`${API}/media/timeline?q=IMG&type=PHOTO`)
      .flush([{ month: '2022-07', count: 1201, cursor: '2022-08-01' }]);
    await fixture.whenStable();
    expect(el.textContent).toContain('1,201 items match');

    button(el, 'Select all results').click();
    const ids = Array.from({ length: 1201 }, (_, i) => `id${i}`);
    http.expectOne(`${API}/media/ids?q=IMG&type=PHOTO`).flush(ids);
    await fixture.whenStable();
    expect(component.selecting()).toBe(true);
    expect(el.textContent).toContain('1,201 selected');

    component.toggleSelected(component.items()[0]); // one can still be left out
    component.bulkTagId.set(1);
    component.bulkTag('add');
    for (const [from, to] of [
      [1, 501],
      [501, 1001],
      [1001, 1201],
    ]) {
      const req = http.expectOne(`${API}/media/bulk/tags`);
      expect(req.request.body).toEqual({ mediaIds: ids.slice(from, to), add: [1], remove: [] });
      expect(component.bulkSaving()).toBe(true);
      req.flush({ updated: to - from });
    }
    expect(component.bulkMessage()?.text).toBe('Added “Beach” to 1,200 items.');
    expect(component.bulkSaving()).toBe(false);
  });

  it('says how far a big tag change got when a later batch fails', () => {
    const { component } = setup();
    http.expectOne(DAYS).flush(daysPage([mediaSummary('id0')]));
    component.selectAll();
    http.expectOne(`${API}/media/ids`).flush(Array.from({ length: 700 }, (_, i) => `id${i}`));
    component.bulkTagId.set(1);
    component.bulkTag('remove');
    http.expectOne(`${API}/media/bulk/tags`).flush({ updated: 500 });
    http
      .expectOne(`${API}/media/bulk/tags`)
      .flush({ message: 'Database down', status: 500 }, { status: 500, statusText: 'Error' });
    expect(component.bulkMessage()).toEqual({
      kind: 'danger',
      text: 'Database down. 500 of 700 items were changed before that.',
    });
    expect(component.bulkSaving()).toBe(false);
  });

  it('drops the selection, and one still loading, when the filters change', async () => {
    const { fixture, component } = setup();
    http.expectOne(DAYS).flush(daysPage([mediaSummary('a')]));
    component.selectAll();
    const ids = http.expectOne(`${API}/media/ids`);
    params.next(convertToParamMap({ q: 'sea' }));
    fixture.detectChanges();
    http.expectOne(`${DAYS}&q=sea`).flush(daysPage([]));
    expect(ids.cancelled).toBe(true);
    expect(component.selectingAll()).toBe(false);
    expect(component.selected().size).toBe(0);
  });

  it('explains an empty "select all" when nothing found is the user’s own', async () => {
    const { fixture, component, el } = setup();
    http.expectOne(DAYS).flush(daysPage([mediaSummary('b', { mine: false })]));
    component.selectAll();
    http.expectOne(`${API}/media/ids`).flush([]);
    await fixture.whenStable();
    expect(el.textContent).toContain('None of these items are yours');
  });

  it('creates a new tag from the bulk bar, or uses the one with that name', async () => {
    const { fixture, component, el } = setup();
    http.expectOne(DAYS).flush(daysPage([mediaSummary('a')]));
    component.startSelecting();
    component.toggleSelected(component.items()[0]);
    component.chooseBulkTag('new');
    component.newTagName.set('  Summer  2024 ');
    await fixture.whenStable();
    button(el, 'Add tag').click();
    const create = http.expectOne(`${API}/tags`);
    expect(create.request.body).toEqual({ name: 'Summer 2024' });
    create.flush(tag(9, 'Summer 2024'));
    const add = http.expectOne(`${API}/media/bulk/tags`);
    expect(add.request.body).toEqual({ mediaIds: ['a'], add: [9], remove: [] });
    add.flush({ updated: 1 });
    expect(component.bulkMessage()?.text).toBe('Added “Summer 2024” to 1 item.');

    component.chooseBulkTag('new');
    component.newTagName.set('beach');
    component.addNamedTag();
    const existing = http.expectOne(`${API}/media/bulk/tags`);
    expect(existing.request.body).toEqual({ mediaIds: ['a'], add: [1], remove: [] });
    existing.flush({ updated: 1 });
  });

  it('reloads after deleting items that are not on screen, and undoes it in batches', async () => {
    const { component } = setup();
    http.expectOne(DAYS).flush(daysPage([mediaSummary('id0')], null, { '2021-06-01': 600 }));
    const ids = Array.from({ length: 600 }, (_, i) => `id${i}`);
    component.selectAll();
    http.expectOne(`${API}/media/ids`).flush(ids);
    component.trashSelected();
    http.expectOne(`${API}/media/bulk/trash`).flush({ updated: 500 });
    http.expectOne(`${API}/media/bulk/trash`).flush({ updated: 100 });
    http.expectOne(DAYS).flush(daysPage([]));
    expect(component.trashed()).toEqual(ids);

    component.undoTrash();
    http.expectOne(`${API}/media/bulk/restore`).flush({ updated: 500 });
    http.expectOne(`${API}/media/bulk/restore`).flush({ updated: 100 });
    http.expectOne(DAYS).flush(daysPage([]));
    expect(component.trashed()).toEqual([]);
  });

  it('shows a load error with a retry', async () => {
    const { fixture, component, el } = setup();
    http
      .expectOne(DAYS)
      .flush({ message: 'Database down', status: 500 }, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    expect(el.textContent).toContain('Database down');
    component.retry();
    http.expectOne(DAYS).flush(daysPage([]));
  });

  const secret = { sensitive: true, locked: true, title: null, thumbUrl: null };

  it('covers sensitive items, shows them once unlocked and covers them again', async () => {
    const { fixture, component, el } = setup();
    signIn();
    http.expectOne(DAYS).flush(daysPage([mediaSummary('a', secret), mediaSummary('b')]));
    await fixture.whenStable();
    const cell = () => el.querySelector<HTMLElement>('[data-media-id="a"]')!;
    expect(cell().querySelector('img')).toBeNull();
    expect(cell().textContent).toContain('Sensitive');
    expect(cell().textContent).not.toContain('Processing');

    cell().click(); // asks for the PIN instead of opening
    expect(component.viewing()).toBeNull();
    const sensitive = TestBed.inject(SensitiveService);
    expect(sensitive.prompt()?.mode).toBe('enter');

    unlock();
    await fixture.whenStable();
    http
      .expectOne(`${API}/media/summaries?ids=a`)
      .flush([mediaSummary('a', { sensitive: true, title: 'Surprise' })]);
    await fixture.whenStable();
    expect(cell().querySelector('img')?.getAttribute('src')).toContain('derivatives/a/thumb');

    sensitive.lock();
    await fixture.whenStable();
    expect(cell().querySelector('img')).toBeNull();
    expect(cell().outerHTML).not.toContain('Surprise');
    expect(el.querySelector('[data-media-id="b"] img')).not.toBeNull();
  });

  it('marks the selected items as sensitive and covers them at once', async () => {
    const { fixture, component, el } = setup();
    signIn();
    http.expectOne(DAYS).flush(daysPage([mediaSummary('a'), mediaSummary('b')]));
    component.startSelecting();
    component.toggleSelected(component.items()[0]);
    component.bulkSensitive(true);
    const req = http.expectOne(`${API}/media/bulk/sensitive`);
    expect(req.request.body).toEqual({ mediaIds: ['a'], sensitive: true });
    req.flush({ updated: 1 });
    await fixture.whenStable();
    expect(el.querySelector('[data-media-id="a"] img')).toBeNull();
    expect(component.bulkMessage()?.text).toBe('1 item is now sensitive and covered.');

    // Showing them for good takes the PIN.
    component.bulkSensitive(false);
    http.expectNone(`${API}/media/bulk/sensitive`);
    expect(TestBed.inject(SensitiveService).prompt()?.unlock).toBe(true);
  });

  it('searches again when locked or unlocked, as the text search skips locked items', async () => {
    const { fixture } = setup({ q: 'beach' });
    signIn();
    http.expectOne(`${DAYS}&q=beach`).flush(daysPage([mediaSummary('b')]));
    await fixture.whenStable();
    unlock();
    await fixture.whenStable();
    http.expectOne(`${DAYS}&q=beach`).flush(daysPage([mediaSummary('a', { sensitive: true })]));
    TestBed.inject(SensitiveService).lock();
    await fixture.whenStable();
    http.expectOne(`${DAYS}&q=beach`).flush(daysPage([]));
  });

  it('starts selecting from an item: its check circle, Ctrl+click or a long press', async () => {
    const { fixture, component, el } = setup();
    http
      .expectOne(DAYS)
      .flush(daysPage([mediaSummary('a'), mediaSummary('b'), mediaSummary('c', { mine: false })]));
    await fixture.whenStable();
    const cell = (id: string) => el.querySelector<HTMLElement>(`[data-media-id="${id}"]`)!;
    const click = (target: Element, init: PointerEventInit = {}) =>
      target.dispatchEvent(new PointerEvent('click', { bubbles: true, ...init }));
    const open = () => component.viewing();

    click(cell('a').querySelector('.check')!, { pointerType: 'mouse' });
    expect([...component.selected()]).toEqual(['a']);
    await fixture.whenStable();
    click(cell('b')); // now a plain click selects, as after pressing Select
    expect([...component.selected()]).toEqual(['a', 'b']);
    expect(open()).toBeNull();

    // "Done" is in the bar that stays in view.
    [...el.querySelectorAll<HTMLElement>('.bulk-bar button')]
      .find((b) => b.textContent!.trim() === 'Done')!
      .click();
    expect(component.selecting()).toBe(false);
    await fixture.whenStable();

    click(cell('b'), { ctrlKey: true });
    expect([...component.selected()]).toEqual(['b']);
    component.stopSelecting();
    await fixture.whenStable();

    document.body.append(el);
    vi.useFakeTimers();
    try {
      const press = (id: string) => {
        cell(id).dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'touch' }),
        );
        vi.advanceTimersByTime(500);
        cell(id).dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      };
      press('c'); // someone else's: can't be selected
      expect(component.selecting()).toBe(false);
      press('a');
      click(cell('a')); // of letting go
      expect([...component.selected()]).toEqual(['a']);
    } finally {
      vi.useRealTimers();
    }
    component.stopSelecting();
    await fixture.whenStable();

    // The circle isn't shown on touch screens until selecting: a tap there opens the item.
    expect(cell('c').querySelector('.check')).toBeNull();
    http.expectNone(`${API}/media/a`);
    vi.stubGlobal('CSS', { escape: (id: string) => id }); // jsdom has none
    click(cell('a').querySelector('.check')!, { pointerType: 'touch' });
    vi.unstubAllGlobals();
    expect(component.selecting()).toBe(false);
    expect(open()).toBe('a');
    await fixture.whenStable();
    http.expectOne(`${API}/media/a`).flush(mediaDetail('a'));
  });
});
