import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { mediaDetail } from '../testing/api-fixtures';
import { TEST_USER } from '../testing/auth-fixtures';
import { AuthService } from './auth.service';
import { UploadQueueService } from './upload-queue.service';

const API = environment.apiUrl;
/** SHA-256 of "hello world". */
const HELLO_SHA = 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9';

describe('UploadQueueService', () => {
  let http: HttpTestingController;
  let queue: UploadQueueService;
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
    queue = TestBed.inject(UploadQueueService);
  });

  afterEach(() => http.verify());

  const file = (name = 'beach.jpg', content = 'hello world', type = 'image/jpeg') =>
    new File([content], name, { type, lastModified: Date.parse('2021-06-01T10:15:30Z') });

  it('hashes, starts, sends the parts to S3 and completes', async () => {
    queue.add([file()]);

    const start = await vi.waitFor(() => http.expectOne(`${API}/uploads`));
    expect(start.request.method).toBe('POST');
    expect(start.request.body).toEqual({
      filename: 'beach.jpg',
      size: 11,
      mimeType: 'image/jpeg',
      sha256: HELLO_SHA,
      lastModified: '2021-06-01T10:15:30.000Z',
    });
    start.flush(
      {
        mediaId: 'm1',
        partSize: 6,
        parts: [
          { partNumber: 1, url: 'https://bucket.example/p1' },
          { partNumber: 2, url: 'https://bucket.example/p2' },
        ],
        expiresAt: '2026-12-19T15:44:00Z',
      },
      { status: 201, statusText: 'Created' },
    );

    const p1 = await vi.waitFor(() => http.expectOne('https://bucket.example/p1'));
    const p2 = http.expectOne('https://bucket.example/p2');
    expect(p1.request.headers.has('Authorization')).toBe(false);
    expect(await (p1.request.body as Blob).text()).toBe('hello ');
    expect(await (p2.request.body as Blob).text()).toBe('world');
    p2.flush('', { headers: { ETag: '"e2"' } });
    p1.flush('', { headers: { ETag: '"e1"' } });

    const complete = await vi.waitFor(() => http.expectOne(`${API}/uploads/m1/complete`));
    expect(complete.request.body).toEqual({
      parts: [
        { partNumber: 1, etag: '"e1"' },
        { partNumber: 2, etag: '"e2"' },
      ],
    });
    complete.flush(mediaDetail('m1', { status: 'PROCESSING' }));

    await vi.waitFor(() => expect(queue.items()[0].state).toBe('done'));
    expect(queue.completed()).toBe(1);
    expect(queue.counts()).toEqual({ pending: 0, done: 1, duplicate: 0, failed: 0 });
  });

  it('reports a duplicate without sending any bytes', async () => {
    queue.add([file()]);
    const start = await vi.waitFor(() => http.expectOne(`${API}/uploads`));
    start.flush(
      {
        timestamp: 'x',
        status: 409,
        error: 'Conflict',
        message: 'This file is already in the library',
        path: '/api/v1/uploads',
        existingMediaId: 'old',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await vi.waitFor(() => expect(queue.items()[0].state).toBe('duplicate'));
    expect(queue.items()[0].mediaId).toBe('old');
  });

  it('rejects unsupported files up front and keeps going with the rest', async () => {
    queue.add([file('notes.txt', 'x', 'text/plain'), file('IMG_1.HEIC', 'hello world', '')]);
    expect(queue.items()[0].state).toBe('failed');
    const start = await vi.waitFor(() => http.expectOne(`${API}/uploads`));
    // Windows browsers give HEIC no type: sent as '' and the server decides by extension.
    expect(start.request.body.mimeType).toBe('');
    expect(start.request.body.filename).toBe('IMG_1.HEIC');
    start.flush({ message: 'nope', status: 400 }, { status: 400, statusText: 'Bad Request' });
    await vi.waitFor(() => expect(queue.items()[1].state).toBe('failed'));
    expect(queue.items()[1].message).toBe('nope');
  });

  it('abandons the server-side upload when S3 keeps failing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      queue.add([file()]);
      const start = await vi.waitFor(() => http.expectOne(`${API}/uploads`));
      start.flush({
        mediaId: 'm2',
        partSize: 100,
        parts: [{ partNumber: 1, url: 'https://bucket.example/p' }],
        expiresAt: 'x',
      });
      for (let attempt = 0; attempt < 3; attempt++) {
        const put = await vi.waitFor(() => http.expectOne('https://bucket.example/p'));
        put.flush('', { status: 503, statusText: 'Slow Down' });
        await vi.advanceTimersByTimeAsync(5000);
      }
      const abort = await vi.waitFor(() => http.expectOne(`${API}/uploads/m2`));
      expect(abort.request.method).toBe('DELETE');
      abort.flush(null);
      await vi.waitFor(() => expect(queue.items()[0].state).toBe('failed'));
      expect(queue.items()[0].message).toContain('503');
    } finally {
      vi.useRealTimers();
    }
  });

  it('forgets everything on sign-out', async () => {
    queue.add([file('notes.txt', 'x', 'text/plain')]);
    expect(queue.items().length).toBe(1);
    user.set(null);
    TestBed.tick();
    expect(queue.items()).toEqual([]);
  });
});
