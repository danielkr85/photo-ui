import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Album, MediaElement } from '../../models/album.model';
import { TimelineMonth } from '../../models/media.model';
import {
  album,
  albumItem,
  mediaDetail,
  mediaElement,
  mediaSummary,
} from '../../testing/api-fixtures';
import { TimelineScrubberComponent } from '../timeline-scrubber/timeline-scrubber.component';
import { AlbumEditorComponent } from './album-editor.component';
import { AlbumMediaPickerComponent } from './album-media-picker.component';
import { AlbumMediaPreviewComponent } from './album-media-preview.component';

const URL = `${environment.apiUrl}/albums/a1`;
const LIBRARY = `${environment.apiUrl}/media?size=60&owner=me`;
const TIMELINE = `${environment.apiUrl}/media/timeline?owner=me`;

describe('AlbumEditorComponent', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    vi.useRealTimers();
  });

  async function setup(loaded: Album, months: TimelineMonth[] = []) {
    TestBed.configureTestingModule({
      imports: [AlbumEditorComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: 'a1' }) } },
        },
      ],
    });
    const fixture = TestBed.createComponent(AlbumEditorComponent);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(URL).flush(loaded);
    fixture.detectChanges();
    http.expectOne(LIBRARY).flush({ items: [mediaSummary('m2')], nextCursor: null });
    http.expectOne(TIMELINE).flush(months);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const root = fixture.nativeElement as HTMLElement;
    const stage = root.querySelector<HTMLElement>('.stage')!;
    // The page is shown at half its size.
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 450 }) as DOMRect;
    const pointer = (type: string, target: Element, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
      Object.assign(event, { pointerId: 1, pointerType: 'mouse' });
      target.dispatchEvent(event);
      fixture.detectChanges();
    };
    return { fixture, http, component, store: component.store, root, stage, pointer };
  }

  const one = () =>
    album('a1', [[mediaElement('e1', 'm1')]], { items: [albumItem('m1')], version: 4 });
  const first = (store: AlbumEditorComponent['store']) => store.page()!.elements[0] as MediaElement;

  it('moves, sizes and turns with the pointer, saves once, and undoes whole gestures', async () => {
    const { http, store, root, stage, pointer } = await setup(one());
    pointer('pointerdown', root.querySelector('[data-element=e1]')!, 100, 100);
    pointer('pointermove', stage, 110, 100);
    pointer('pointermove', stage, 150, 120);
    pointer('pointerup', stage, 150, 120);
    expect(first(store)).toMatchObject({ x: 200, y: 140, width: 400, height: 300 });

    pointer('pointerdown', root.querySelector('[data-handle=se]')!, 300, 220);
    expect(stage.style.cursor).toBe('nwse-resize');
    pointer('pointermove', stage, 400, 295);
    pointer('pointerup', stage, 400, 295);
    expect(first(store)).toMatchObject({ x: 200, y: 140, width: 600, height: 450 });

    expect(stage.style.cursor).toBe('');
    const side = root.querySelector<HTMLElement>('[data-handle=e]')!;
    expect(side.style.cursor).toBe('ew-resize');

    // From above the centre (500, 365) to its right: a quarter turn.
    pointer('pointerdown', root.querySelector('[data-handle=rotate]')!, 250, 50);
    pointer('pointermove', stage, 500, 182.5);
    pointer('pointerup', stage, 500, 182.5);
    expect(first(store).rotation).toBe(90);

    await vi.advanceTimersByTimeAsync(1300);
    const save = http.expectOne(URL);
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({
      version: 4,
      title: 'Christmas 2026',
      description: null,
      theme: 'christmas',
      siteTheme: { palette: null, brightness: null },
      pages: store.pages(),
      music: { kind: 'NONE', tune: null },
    });
    save.flush({ ...one(), version: 5 });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.dirty()).toBe(false);

    store.undo();
    store.undo();
    expect(first(store)).toMatchObject({ x: 200, y: 140, width: 400, rotation: 0 });
    store.undo();
    expect(first(store)).toMatchObject({ x: 100, y: 100 });
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(first(store)).toMatchObject({ x: 200, y: 140 });
    await vi.advanceTimersByTimeAsync(1300);
    const again = http.expectOne(URL);
    expect(again.request.body.version).toBe(5);
    again.flush({ ...one(), version: 6 });
  });

  it('moves and zooms a photo inside its frame, which stays put', async () => {
    const { http, fixture, store, root, stage, pointer } = await setup(one());
    pointer('pointerdown', root.querySelector('[data-element=e1]')!, 100, 100);
    pointer('pointerup', stage, 100, 100);
    stage.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    const inside = root.querySelector<HTMLElement>('.selection.cropping')!;
    expect(root.querySelector('.handle')).toBeNull();
    expect(root.querySelector<HTMLImageElement>('.ghosts img')!.src).toContain('m1/preview.webp');

    // The opening is 352 by 252 page units, the picture 352 by 264: only up and down is left to go.
    pointer('pointerdown', inside, 100, 100);
    pointer('pointermove', stage, 110, 101.5);
    pointer('pointerup', stage, 110, 101.5);
    expect(first(store)).toMatchObject({ x: 100, y: 100, crop: { x: 0.5, y: 0.25, zoom: 1 } });

    const zoomIn = root.querySelector<HTMLElement>('.crop-bar [aria-label="Zoom in"]')!;
    pointer('pointerdown', zoomIn, 0, 0);
    zoomIn.click();
    fixture.detectChanges();
    expect(first(store).crop!.zoom).toBe(1.25);
    const picture = root.querySelector<HTMLElement>('[data-element=e1] .picture img')!;
    expect(picture.style.width).toBe('125%');

    const element = root.querySelector('[data-element=e1]')!;
    const press = (key: string) => {
      element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };
    press('ArrowRight');
    expect(first(store).crop!.x).toBeLessThan(0.5);
    press('Delete'); // not while inside
    press('Escape');
    expect(root.querySelector('.cropping')).toBeNull();
    expect(store.selectedId()).toBe('e1');

    await vi.advanceTimersByTimeAsync(1300);
    const save = http.expectOne(URL);
    expect(save.request.body.pages[0].elements[0].crop).toEqual(first(store).crop);
    save.flush({ ...one(), version: 5 });

    press('Enter');
    expect(root.querySelector('.cropping')).not.toBeNull();
    root.querySelector<HTMLElement>('.crop-bar [aria-label="Back to the middle"]')!.click();
    expect(first(store).crop).toBeNull();
    pointer('pointerdown', stage, 590, 440); // beside it
    expect(root.querySelector('.selection')).toBeNull();
    await vi.advanceTimersByTimeAsync(1300);
    http.expectOne(URL).flush({ ...one(), version: 6 });
  });

  it('finds photos with the time slider', async () => {
    const months = ['2021-06', '2020-03', '2019-12'].map((month) => ({
      month,
      count: 5,
      cursor: `${month}-28`,
    }));
    const { http, fixture, root } = await setup(one(), months);
    const slider = fixture.debugElement.query(By.directive(TimelineScrubberComponent));
    const scrubber = slider.componentInstance as TimelineScrubberComponent;
    expect(scrubber.current()).toBe('2021-06'); // the month of the photo on top
    const list = (item: string) => {
      const request = http.expectOne((r) => r.url === `${environment.apiUrl}/media`);
      request.flush({ items: [mediaSummary(item)], nextCursor: null });
      fixture.detectChanges();
      const { params } = request.request;
      return [params.get('from'), params.get('to'), params.get('owner')];
    };

    scrubber.picked.emit(months[1]);
    expect(list('m3')).toEqual([null, '2020-03-31', 'me']);
    const picker = root.querySelector('app-album-media-picker')!;
    expect(picker.querySelector('[role=status]')!.textContent).toContain('Until');

    scrubber.periodPicked.emit({ from: '2019-12-01', to: '2020-03-31' });
    expect(list('m4')).toEqual(['2019-12-01', '2020-03-31', 'me']);
    expect(scrubber.period()).toEqual({ from: '2019-12-01', to: '2020-03-31' });

    scrubber.picked.emit(months[2]); // within the period
    expect(list('m5')).toEqual(['2019-12-01', '2019-12-31', 'me']);
    scrubber.picked.emit(months[0]); // beyond it, and the newest there is
    expect(list('m6')).toEqual([null, null, 'me']);

    scrubber.picked.emit(months[2]);
    list('m7');
    Array.from(picker.querySelectorAll('button'))
      .find((b) => b.textContent!.trim() === 'All dates')!
      .click();
    expect(list('m8')).toEqual([null, null, 'me']);
  });

  it('gives the site a look for as long as the album is open', async () => {
    const { http, fixture, component, store, root } = await setup(one());
    const html = document.documentElement;
    component.tab.set('page');
    fixture.detectChanges();
    for (const [id, value] of [
      ['sitePalette', 'ocean'],
      ['siteBrightness', 'dark'],
    ]) {
      const select = root.querySelector<HTMLSelectElement>(`#${id}`)!;
      expect(select.value).toBe('');
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }
    expect([html.dataset['palette'], html.dataset['bsTheme']]).toEqual(['ocean', 'dark']);
    store.undo();
    fixture.detectChanges();
    expect(html.dataset['bsTheme']).toBe('light');
    await vi.advanceTimersByTimeAsync(1300);
    const save = http.expectOne(URL);
    expect(save.request.body.siteTheme).toEqual({ palette: 'ocean', brightness: null });
    save.flush({ ...one(), version: 5 });
  });

  it('selects without moving on a click, and works with the keyboard', async () => {
    const { http, fixture, store, root, stage, pointer } = await setup(one());
    const element = root.querySelector('[data-element=e1]')!;
    pointer('pointerdown', element, 100, 100);
    pointer('pointermove', stage, 101, 101);
    pointer('pointerup', stage, 101, 101);
    expect(store.selectedId()).toBe('e1');
    expect(store.dirty()).toBe(false);

    const press = (key: string) =>
      element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('ArrowRight');
    press('.');
    expect(first(store)).toMatchObject({ x: 110, rotation: 5 });
    press('+');
    expect(first(store)).toMatchObject({ x: 100, y: 92.5, width: 420, height: 315 });
    press('Delete');
    fixture.detectChanges();
    expect(root.querySelector('[data-element]')).toBeNull();
    await vi.advanceTimersByTimeAsync(1300);
    http.expectOne(URL).flush({ ...one(), version: 5 });
  });

  it('adds photos by click or by dropping them, framed like the theme', async () => {
    const { http, component, store, root } = await setup(one());
    root.querySelector<HTMLElement>('app-album-media-picker .photos button')!.click();
    const added = store.selected() as MediaElement;
    expect(added).toMatchObject({ mediaId: 'm2', width: 460, height: 345, caption: null });
    expect(added.frame!.style).toBe('lights');

    store.dragged = { sticker: 'christmas/tree' };
    component.drop(new MouseEvent('drop', { clientX: 300, clientY: 200 }) as DragEvent);
    expect(store.selected()).toMatchObject({ sticker: 'christmas/tree', x: 510, y: 310 });
    await vi.advanceTimersByTimeAsync(1300);
    http.expectOne(URL).flush({ ...one(), version: 5 });
  });

  it('shows a photo large before adding it, and steps through the list', async () => {
    const { http, fixture, store, root } = await setup(one());
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    const click = (selector: string) => {
      root.querySelector<HTMLElement>(selector)!.click();
      fixture.detectChanges();
    };
    const flush = (id: string) => {
      http
        .expectOne(`${environment.apiUrl}/media/${id}`)
        .flush(mediaDetail(id, { previewUrl: `https://bucket.example/${id}.webp` }));
      fixture.detectChanges();
      return root.querySelector<HTMLImageElement>('dialog .preview')!.src;
    };
    const preview = fixture.debugElement.query(By.directive(AlbumMediaPreviewComponent))
      .componentInstance as AlbumMediaPreviewComponent;
    const picker = fixture.debugElement.query(By.directive(AlbumMediaPickerComponent))
      .componentInstance as AlbumMediaPickerComponent;
    picker.items.set([
      mediaSummary('m2'),
      mediaSummary('m3', { sensitive: true, locked: true, thumbUrl: null }),
      mediaSummary('m4'),
    ]);
    fixture.detectChanges();
    expect(root.querySelectorAll('.look').length).toBe(2); // nothing to see of a locked one

    click('.look');
    expect(flush('m2')).toBe('https://bucket.example/m2.webp');
    expect(store.dirty()).toBe(false);
    expect(root.querySelector('dialog .before')).toBeNull();
    const dialog = root.querySelector('dialog')!;
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(flush('m4')).toBe('https://bucket.example/m4.webp'); // past the locked one
    expect(root.querySelector('dialog .after')).toBeNull();

    click('dialog .bar .btn');
    expect(back).toHaveBeenCalledOnce();
    preview.popped();
    fixture.detectChanges();
    expect(root.querySelector('dialog')).toBeNull();
    expect(store.selected()).toMatchObject({ mediaId: 'm4' });

    click('.look');
    flush('m2');
    click('dialog .closer');
    preview.popped();
    expect(store.page()!.elements).toHaveLength(2); // only looked at
    back.mockRestore();
    await vi.advanceTimersByTimeAsync(1300);
    http.expectOne(URL).flush({ ...one(), version: 5 });
  });

  it('sets how a page appears, and shows it', async () => {
    const two = album('a1', [[], []]);
    const { http, fixture, component, store, root } = await setup(two);
    store.showPage(1);
    component.tab.set('page');
    fixture.detectChanges();
    const select = root.querySelector<HTMLSelectElement>('#transition')!;
    expect(select.value).toBe('turn');
    select.value = 'flip';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(store.pages().map((p) => p.transition)).toEqual([null, 'flip']);
    expect(root.querySelector('app-album-book.preview')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(600);
    fixture.detectChanges();
    expect(root.querySelector('.book')!.getAttribute('data-transition')).toBe('flip');
    await vi.advanceTimersByTimeAsync(1100);
    fixture.detectChanges();
    expect(root.querySelector('app-album-book')).toBeNull();
    const save = http.expectOne(URL);
    expect(save.request.body.pages[1].transition).toBe('flip');
    save.flush({ ...two, version: 2 });
  });

  it('saves the rest before leaving, and stays when that fails', async () => {
    const { http, fixture, component, store, root } = await setup(one());
    component.setTitle('Our Christmas');
    let leaving = component.canLeave();
    http
      .expectOne((r) => r.body.title === 'Our Christmas')
      .flush(
        { status: 409, message: 'This album was changed somewhere else' },
        { status: 409, statusText: 'Conflict' },
      );
    expect(await leaving).toBe(false);
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')!.textContent).toContain('changed somewhere else');
    expect(store.content()!.title).toBe('Our Christmas');

    component.load();
    http.expectOne(URL).flush({ ...one(), title: 'Theirs', version: 9 });
    expect(store.content()!.title).toBe('Theirs');
    component.setTitle(' ');
    leaving = component.canLeave();
    expect(await leaving).toBe(false); // no request without a title
    component.setTitle('Both');
    leaving = component.canLeave();
    const save = http.expectOne(URL);
    expect(save.request.body.version).toBe(9);
    save.flush({ ...one(), version: 10 });
    expect(await leaving).toBe(true);
  });

  it('shares with the chosen groups and people, and says what they will not see', async () => {
    const theirs = album('a1', [[mediaElement('e1', 'm1')]], {
      items: [albumItem('m1', { opened: false, ownerName: 'Bob' })],
      sharing: { groups: [{ id: 3, name: 'Family' }], users: [] },
    });
    const { http, fixture, component, root } = await setup(theirs);
    component.tab.set('share');
    fixture.detectChanges();
    http.expectOne(`${environment.apiUrl}/albums/sharing-options`).flush({
      groups: [
        { id: 3, name: 'Family' },
        { id: 4, name: 'Friends' },
      ],
      users: [{ id: 9, name: 'Vera' }],
    });
    fixture.detectChanges();
    const panel = root.querySelector('app-album-sharing')!;
    expect(panel.textContent).toContain('1 photo by Bob: hidden here');
    expect(panel.textContent).toContain('An admin can show it');
    panel.querySelector<HTMLElement>('#share-group-3')!.click();
    panel.querySelector<HTMLElement>('#share-user-9')!.click();
    fixture.detectChanges();
    panel.querySelector<HTMLElement>('.btn-primary')!.click();
    const save = http.expectOne(`${URL}/sharing`);
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({ groupIds: [], userIds: [9] });
    save.flush({ ...theirs, sharing: { groups: [], users: [{ id: 9, name: 'Vera' }] } });
    fixture.detectChanges();
    expect(panel.textContent).toContain('Sharing saved');
  });

  /** The strip's pages lie 100 pixels apart, which jsdom doesn't know. */
  function layOut(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-page]').forEach((page, i) => {
      Object.defineProperty(page, 'offsetLeft', { value: i * 100, configurable: true });
    });
    return root.querySelector<HTMLElement>('.strip')!;
  }

  it('moves pages by dragging, in one step to undo, and keeps showing the same page', async () => {
    const { http, store, root, pointer } = await setup(album('a1', [[], [], []]));
    const strip = layOut(root);
    const order = () => store.pages().map((p) => p.id);
    const mini = (i: number) => root.querySelector<HTMLElement>(`[data-page="${i}"]`)!;
    pointer('pointerdown', mini(0), 50, 0);
    pointer('pointermove', strip, 52, 0);
    pointer('pointermove', strip, 130, 0);
    expect(mini(0).style.translate).toBe('80px');
    expect(mini(1).style.translate).toBe('-100px');
    expect(mini(0).textContent).toContain('2');
    pointer('pointermove', strip, 900, 0); // not beyond the last place
    expect(mini(0).style.translate).toBe('200px');
    expect(order()).toEqual(['p1', 'p2', 'p3']);
    pointer('pointerup', strip, 900, 0);
    expect(order()).toEqual(['p2', 'p3', 'p1']);
    expect(store.page()!.id).toBe('p1');
    expect(mini(0).style.translate).toBe('');

    store.undo();
    expect(order()).toEqual(['p1', 'p2', 'p3']);
    pointer('pointerdown', mini(2), 250, 0);
    pointer('pointermove', strip, 100, 0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    pointer('pointerup', strip, 100, 0);
    expect(order()).toEqual(['p1', 'p2', 'p3']);

    pointer('pointerdown', mini(1), 150, 0);
    pointer('pointerup', mini(1), 151, 0);
    mini(1).click();
    expect(store.pageIndex()).toBe(1);
    await vi.advanceTimersByTimeAsync(1300);
    http.match(URL).forEach((save) => save.flush(album('a1', [[], [], []], { version: 2 })));
  });

  it('needs a finger to hold a page before it moves', async () => {
    const { store, root } = await setup(album('a1', [[], []]));
    const strip = layOut(root);
    const touch = (type: string, target: Element, x: number) =>
      target.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, button: 0 }), {
          pointerId: 5,
          pointerType: 'touch',
        }),
      );
    const page = root.querySelector('[data-page="0"]')!;
    touch('pointerdown', page, 50);
    touch('pointermove', strip, 150); // scrolling
    vi.advanceTimersByTime(400);
    touch('pointerup', strip, 150);
    expect(store.dirty()).toBe(false);
    touch('pointerdown', page, 50);
    vi.advanceTimersByTime(400);
    touch('pointermove', strip, 150);
    touch('pointerup', strip, 150);
    expect(store.pages().map((p) => p.id)).toEqual(['p2', 'p1']);
  });

  it('picks a part of a video, and only then changes the page', async () => {
    const loaded = album('a1', [[mediaElement('e1', 'v1')]], {
      items: [
        albumItem('v1', {
          type: 'VIDEO',
          durationMs: 20_000,
          playbackUrl: 'https://b.example/v.mp4',
        }),
      ],
    });
    const { fixture, store, root, pointer } = await setup(loaded);
    const refresh = () => fixture.detectChanges();
    store.select('e1');
    refresh();
    const button = (text: string) =>
      Array.from(root.querySelectorAll('button')).find((b) => b.textContent!.includes(text))!;
    button('Pick a part').click();
    refresh();
    const track = root.querySelector<HTMLElement>('.track')!;
    track.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
    expect(button('Use all of it')).toBeTruthy();
    pointer('pointerdown', track.querySelector('.grip')!, 0, 0);
    pointer('pointermove', track, 50, 0);
    pointer('pointerup', track, 50, 0);
    pointer('pointerdown', track.querySelector('.grip.end')!, 200, 0);
    pointer('pointermove', track, 10, 0); // not before the start
    pointer('pointermove', track, 100, 0);
    pointer('pointerup', track, 100, 0);
    pointer('pointerdown', track.querySelector('.part')!, 75, 0);
    pointer('pointermove', track, 85, 0);
    pointer('pointerup', track, 85, 0);
    const end = track.querySelector<HTMLElement>('.grip.end')!;
    end.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    refresh();
    expect(end.getAttribute('aria-valuetext')).toBe('0:11.1');
    expect(first(store).trim).toBeNull();
    button('Use this part').click();
    window.dispatchEvent(new PopStateEvent('popstate'));
    refresh();
    expect(first(store).trim).toEqual({ startMs: 6000, endMs: 11_100 });
    expect(root.querySelector('dialog')).toBeNull();
    expect(root.textContent).toContain('0:06.0 – 0:11.1');
    button('Play all of it').click();
    expect(first(store).trim).toBeNull();
  });
});
