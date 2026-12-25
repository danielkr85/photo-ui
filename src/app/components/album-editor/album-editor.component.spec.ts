import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Album, MediaElement } from '../../models/album.model';
import { album, albumItem, mediaElement, mediaSummary } from '../../testing/api-fixtures';
import { AlbumEditorComponent } from './album-editor.component';

const URL = `${environment.apiUrl}/albums/a1`;
const LIBRARY = `${environment.apiUrl}/media?size=60&owner=me`;

describe('AlbumEditorComponent', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    vi.useRealTimers();
  });

  async function setup(loaded: Album) {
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
      items: [albumItem('m1', { opened: false })],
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
    expect(panel.textContent).toContain('1 item belongs to someone other');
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
});
