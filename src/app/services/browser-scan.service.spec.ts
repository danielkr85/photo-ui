import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { scan } from '../testing/api-fixtures';
import { TEST_USER } from '../testing/auth-fixtures';
import { AuthService } from './auth.service';
import { BrowserScanService, pickedFolder } from './browser-scan.service';

const API = environment.apiUrl;
/** SHA-256 of "hello world". */
const HELLO_SHA = 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9';

/** A file as `<input webkitdirectory>` gives it. */
function picked(relativePath: string, content = 'hello world'): File {
  const file = new File([content], relativePath.split('/').pop()!, {
    lastModified: Date.parse('2020-02-02T02:02:02Z'),
  });
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath });
  return file;
}

describe('pickedFolder', () => {
  it('strips the folder name, skips hidden and NAS files and sorts by path', () => {
    const result = pickedFolder([
      picked('Pictures/b.jpg'),
      picked('Pictures/.DS_Store'),
      picked('Pictures/@eaDir/b.jpg/thumb.jpg'),
      picked('Pictures/2020/a.mov'),
      picked('Pictures/.hidden/c.jpg'),
    ]);
    expect(result.name).toBe('Pictures');
    expect(result.files.map((f) => f.path)).toEqual(['2020/a.mov', 'b.jpg']);
  });
});

describe('BrowserScanService', () => {
  let http: HttpTestingController;
  let service: BrowserScanService;
  const user = signal<typeof TEST_USER | null>(TEST_USER);

  beforeEach(() => {
    user.set(TEST_USER);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(BrowserScanService);
  });

  afterEach(() => http.verify());

  it('hashes photos and videos, sends the batch, then finishes the scan', async () => {
    const files = pickedFolder([picked('P/a.jpg'), picked('P/notes.txt', 'text')]).files;
    const done = service.run(7, files);

    const batch = await vi.waitFor(() => http.expectOne(`${API}/admin/scans/7/items`));
    expect(batch.request.body).toEqual({
      items: [
        { path: 'a.jpg', size: 11, lastModified: '2020-02-02T02:02:02.000Z', sha256: HELLO_SHA },
        // Not a photo or video: listed without reading it.
        { path: 'notes.txt', size: 4, lastModified: '2020-02-02T02:02:02.000Z' },
      ],
    });
    batch.flush(scan(7, { source: 'BROWSER', status: 'RUNNING' }));
    const finish = await vi.waitFor(() => http.expectOne(`${API}/admin/scans/7/finish`));
    expect(finish.request.method).toBe('POST');
    finish.flush(scan(7, { source: 'BROWSER' }));
    await done;

    expect(service.progress()).toEqual({
      scanId: 7,
      state: 'done',
      total: 2,
      done: 2,
      error: null,
    });
    expect([...service.filesFor(7)!.keys()]).toEqual(['a.jpg', 'notes.txt']);
  });

  it('sends the JSON files of a Google Takeout first and leaves them out of the items', async () => {
    const files = pickedFolder([
      picked('P/a.jpg'),
      picked('P/a.jpg.supplemental-metadata.json', '{"photoTakenTime":{}}'),
      picked('P/metadata.json', '{}'),
    ]).files;
    const done = service.run(7, files);
    const sidecars = await vi.waitFor(() => http.expectOne(`${API}/admin/scans/7/sidecars`));
    expect(sidecars.request.body).toEqual({
      files: [
        { path: 'a.jpg.supplemental-metadata.json', content: '{"photoTakenTime":{}}' },
        { path: 'metadata.json', content: '{}' },
      ],
    });
    sidecars.flush({ accepted: ['a.jpg.supplemental-metadata.json'] });
    const batch = await vi.waitFor(() => http.expectOne(`${API}/admin/scans/7/items`));
    expect(batch.request.body.items.map((i: { path: string }) => i.path)).toEqual([
      'a.jpg',
      'metadata.json',
    ]);
    batch.flush(scan(7, { source: 'BROWSER', status: 'RUNNING' }));
    (await vi.waitFor(() => http.expectOne(`${API}/admin/scans/7/finish`))).flush(scan(7));
    await done;
    expect(service.progress()).toMatchObject({ state: 'done', total: 3, done: 3 });
  });

  it('cancels the scan on the server when sending fails', async () => {
    const done = service.run(8, pickedFolder([picked('P/a.jpg')]).files);
    (await vi.waitFor(() => http.expectOne(`${API}/admin/scans/8/items`))).flush(
      { status: 400, message: 'This scan has already finished' },
      { status: 400, statusText: 'Bad Request' },
    );
    await done;
    expect(service.progress()?.state).toBe('failed');
    expect(service.progress()?.error).toBe('This scan has already finished');
    http.expectOne(`${API}/admin/scans/8/cancel`).flush(scan(8, { status: 'CANCELLED' }));
  });

  it('forgets everything on sign-out', async () => {
    service.attach(9, pickedFolder([picked('P/a.jpg')]).files);
    user.set(null);
    TestBed.tick();
    expect(service.filesFor(9)).toBeUndefined();
    expect(service.progress()).toBeNull();
  });
});
