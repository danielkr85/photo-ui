import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../environments/environment';
import { SensitiveService } from '../../services/sensitive.service';
import { album, albumItem, mediaElement } from '../../testing/api-fixtures';
import { FakeAudioContext } from '../../testing/audio-fixtures';
import { signIn, unlock } from '../../testing/sensitive-fixtures';
import { AlbumViewerComponent } from './album-viewer.component';

const URL = `${environment.apiUrl}/albums/a1`;

describe('AlbumViewerComponent', () => {
  beforeEach(() => {
    FakeAudioContext.allowed = true;
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'albums/:id', component: AlbumViewerComponent }]),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/albums/a1', AlbumViewerComponent);
    const root = harness.routeNativeElement as HTMLElement;
    const settle = async () => {
      await harness.fixture.whenStable();
      harness.detectChanges();
    };
    return { http, component, root, settle };
  }

  const shared = () =>
    album(
      'a1',
      [
        [mediaElement('e1', 'm1', { caption: 'The tree' })],
        [mediaElement('e2', 'v1'), mediaElement('e3', 's1')],
      ],
      {
        mine: false,
        canEdit: false,
        ownerName: 'Carol',
        sharing: null,
        music: { kind: 'TUNE', tune: 'jingle-bells' },
        items: [
          albumItem('m1'),
          albumItem('v1', { type: 'VIDEO', clipUrl: 'https://bucket.example/clip.mp4' }),
          albumItem('s1', { sensitive: true, locked: true, thumbUrl: null, previewUrl: null }),
        ],
      },
    );

  it('zooms the page in full screen, and photos wherever they open', async () => {
    const { http, component, root, settle } = await setup();
    http.expectOne(URL).flush(shared());
    await settle();
    const press = (key: string) =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    const book = root.querySelector<HTMLElement>('app-album-book')!;
    press('z');
    expect(book.style.transform).toBe('');

    press('f');
    await settle();
    press('z');
    expect(book.style.transform).toContain('scale(2.5)');
    await settle();
    expect(root.querySelector('.show [aria-label="Show the whole page"]')).not.toBeNull();
    press('Escape'); // back to the whole page first
    expect(book.style.transform).toBe('');
    expect(component.full()).toBe(true);
    press('+');
    expect(book.style.transform).toContain('scale(1.4)');
    press('ArrowRight');
    await settle();
    expect(book.style.transform).toBe('');
    press('ArrowLeft');
    await settle();

    root.querySelector<HTMLElement>('app-album-page button')!.click();
    await settle();
    const dialog = root.querySelector('dialog')!;
    const photo = dialog.querySelector<HTMLElement>('.photo')!;
    dialog.querySelector<HTMLElement>('[aria-label="Zoom in"]')!.click();
    expect(photo.style.transform).toContain('scale(2.5)');
    expect(book.style.transform).toBe('');
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(photo.style.transform).toBe('');
    expect(component.opened()).not.toBeNull();
    component.popped();
  });

  it('brings along the look the album maker chose for the site', async () => {
    const { http, settle } = await setup();
    const siteTheme = { palette: 'meadow', brightness: 'dark' } as const;
    http.expectOne(URL).flush({ ...shared(), siteTheme });
    await settle();
    const { palette, bsTheme } = document.documentElement.dataset;
    expect([palette, bsTheme]).toEqual(['meadow', 'dark']);
  });

  it('turns pages and opens photos without asking the library for them', async () => {
    const { http, component, root, settle } = await setup();
    http.expectOne(URL).flush(shared());
    await settle();
    expect(root.textContent).toContain('By Carol');
    expect(root.querySelector('a[href$="/edit"]')).toBeNull();

    root.querySelector<HTMLElement>('app-album-page button')!.click();
    await settle();
    const dialog = root.querySelector('dialog')!;
    expect(dialog.querySelector('img')!.src).toContain('m1/thumb.webp');
    const preview = dialog.querySelector<HTMLImageElement>('img.preview')!;
    expect(preview.src).toContain('m1/preview.webp');
    preview.dispatchEvent(new Event('load'));
    await settle();
    expect(preview.classList).toContain('loaded');
    expect(dialog.textContent).toContain('The tree');

    // It leads to the photos of its page only: here there are no others.
    expect(dialog.querySelector('[aria-label="Next"]')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await settle();
    expect(component.opened()!.element.id).toBe('e1');
    component.popped();
    await settle();
    expect(root.querySelector('dialog')).toBeNull();
    expect(root.textContent).toContain('Page 1 of 2');

    // The video's copy isn't ready: its silent clip, and why.
    component.turn(1);
    await settle();
    root.querySelector<HTMLElement>('app-album-page [data-element="e2"]')!.click();
    await settle();
    const second = root.querySelector('dialog')!;
    expect(second.querySelector('video')!.src).toContain('clip.mp4');
    expect(second.textContent).toContain('still being prepared');
    expect(second.querySelector('[aria-label="Previous"]')).toBeNull();
    second.querySelector<HTMLElement>('[aria-label="Next"]')!.click();
    await settle();
    expect(component.opened()!.element.id).toBe('e3');
    expect(second.querySelector('[aria-label="Next"]')).toBeNull();

    component.popped();
    await settle();
    expect(root.querySelector('dialog')).toBeNull();
    expect(root.textContent).toContain('Page 2 of 2');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await settle();
    expect(root.textContent).toContain('Page 1 of 2');
    http.verify();
  });

  it('plays on opening, can be muted, and waits for a click where the browser insists', async () => {
    FakeAudioContext.allowed = false; // loaded directly, nothing clicked yet
    const { http, component, root, settle } = await setup();
    http.expectOne(URL).flush(shared());
    await settle();
    const speaker = () => root.querySelector<HTMLElement>('[data-sound]')!;
    expect(speaker().getAttribute('aria-label')).toBe('Tap for sound');
    expect(speaker().textContent).toContain('Tap for sound');

    FakeAudioContext.allowed = true;
    document.body.click();
    await settle();
    expect(FakeAudioContext.last.state).toBe('running');
    expect(speaker().getAttribute('aria-label')).toBe('Mute');
    speaker().click();
    await settle();
    expect(FakeAudioContext.last.state).toBe('suspended');
    expect(speaker().getAttribute('aria-label')).toBe('Unmute');

    // Muted stays muted after a video, which silences the music by itself.
    component.music.hold(true);
    component.music.hold(false);
    expect(FakeAudioContext.last.state).toBe('suspended');
    speaker().click();
    expect(FakeAudioContext.last.state).toBe('running');
    component.music.hold(true);
    expect(FakeAudioContext.last.state).toBe('suspended');
    component.music.hold(false);
    expect(FakeAudioContext.last.state).toBe('running');
    http.verify();
  });

  it('turns pages with their transitions, backwards the other way round, also in full screen', async () => {
    const { http, root, settle } = await setup();
    const loaded = shared();
    loaded.pages[1].transition = 'slide';
    http.expectOne(URL).flush(loaded);
    await settle();
    const press = async (key: string) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key }));
      await settle();
    };
    const book = root.querySelector('.book')!;
    expect(book.getAttribute('data-transition')).toBe('fade');
    await press('f');
    expect(root.querySelector('.show.full')).not.toBeNull();
    await press('ArrowRight');
    expect(book.getAttribute('data-transition')).toBe('slide');
    expect(book.classList).not.toContain('back');
    expect(root.querySelector('.pages')!.textContent).toBe('2 / 2');
    await press('ArrowLeft');
    expect(book.getAttribute('data-transition')).toBe('slide');
    expect(book.classList).toContain('back');
    await press('Escape');
    expect(root.querySelector('.show.full')).toBeNull();
    http.verify();
  });

  it('plays the silent clips of videos with the page, and says that there is more', async () => {
    const { http, root, settle } = await setup();
    http.expectOne(URL).flush(shared());
    await settle();
    expect(root.querySelector('.picture video')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await settle();
    const clip = root.querySelector<HTMLVideoElement>('.picture video')!;
    expect(clip.src).toBe('https://bucket.example/clip.mp4');
    expect(clip.muted).toBe(true);
    expect(clip.classList).not.toContain('started');
    clip.dispatchEvent(new Event('playing'));
    await settle();
    expect(clip.classList).toContain('started');
    expect(root.querySelector('app-video-badge')!.textContent).toContain('Watch video');
    http.verify();
  });

  it('plays only the picked part of a video, on the page and opened', async () => {
    const { http, component, root, settle } = await setup();
    const loaded = shared();
    const video = loaded.items.find((i) => i.type === 'VIDEO')!;
    video.playbackUrl = 'https://bucket.example/playback.mp4?sig=1';
    for (const e of loaded.pages[1].elements) {
      if (e.kind === 'MEDIA' && e.mediaId === video.id) {
        e.trim = { startMs: 2000, endMs: 7000 };
      }
    }
    http.expectOne(URL).flush(loaded);
    await settle();
    component.turn(1);
    await settle();
    const part = 'https://bucket.example/playback.mp4?sig=1#t=2';
    const onPage = root.querySelector<HTMLVideoElement>('.picture video')!;
    expect(onPage.src).toBe(part);
    expect(onPage.muted).toBe(true);
    expect(root.querySelector('app-video-badge')!.textContent).toContain('0:05');
    onPage.closest('button')!.click();
    await settle();
    expect(root.querySelector<HTMLVideoElement>('dialog video')!.src).toBe(part);
    component.popped();
    http.verify();
  });

  it('knows a photo that fills the page as its background', async () => {
    const { http, root, settle } = await setup();
    const loaded = shared();
    loaded.pages[0].elements.unshift(
      mediaElement('back', 'm1', { x: 0, y: 0, width: 1200, height: 900 }),
    );
    http.expectOne(URL).flush(loaded);
    await settle();
    const backdrops = root.querySelectorAll<HTMLElement>('app-album-page .backdrop');
    expect(Array.from(backdrops).map((e) => e.dataset['element'])).toEqual(['back']);
    http.verify();
  });

  it('lets a background move behind the photos', async () => {
    const { http, root, settle } = await setup();
    const loaded = shared();
    loaded.pages[0].background.animation = 'snow';
    http.expectOne(URL).flush(loaded);
    await settle();
    const effect = root.querySelector('.sheet')!.firstElementChild!;
    expect(effect.getAttribute('data-effect')).toBe('snow');
    expect(effect.getAttribute('aria-hidden')).toBe('true');
    expect(effect.classList).not.toContain('still');
    http.verify();
  });

  it('hides the controls in full screen while the mouse rests', async () => {
    const { http, component, settle } = await setup();
    http.expectOne(URL).flush(shared());
    await settle();
    vi.useFakeTimers();
    try {
      const move = (screenX: number) =>
        document.dispatchEvent(new MouseEvent('pointermove', { screenX, screenY: 5 }));
      component.toggleFull();
      TestBed.tick();
      move(1);
      vi.advanceTimersByTime(3000);
      expect(component.idle()).toBe(true);
      move(1); // reported again without having moved
      expect(component.idle()).toBe(true);
      move(2);
      expect(component.idle()).toBe(false);
      vi.advanceTimersByTime(3000);
      component.toggleFull();
      TestBed.tick();
      expect(component.idle()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    http.verify();
  });

  it('asks for the PIN for sensitive photos, and covers them again', async () => {
    const { http, component, root, settle } = await setup();
    signIn();
    http.expectOne(URL).flush(shared());
    await settle();
    component.turn(1);
    await settle();
    const locked = root.querySelector<HTMLElement>('[aria-label^="Sensitive, locked"]')!;
    locked.click();
    expect(TestBed.inject(SensitiveService).prompt()).not.toBeNull();
    expect(root.querySelector('dialog')).toBeNull();

    unlock();
    await settle();
    const open = shared();
    open.items[2] = albumItem('s1', { sensitive: true });
    http.expectOne(URL).flush(open);
    await settle();
    expect(root.querySelector('img[src*="s1/preview"]')).not.toBeNull();

    TestBed.inject(SensitiveService).lock();
    await settle();
    expect(root.querySelector('img[src*="s1/preview"]')).toBeNull();
    http.verify();
  });
});
