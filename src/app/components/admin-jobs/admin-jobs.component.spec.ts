import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Job, JobDetail, JobPage, JobStats } from '../../models/job.model';
import { AdminJobsComponent } from './admin-jobs.component';

const URL = `${environment.apiUrl}/admin/jobs`;

const job = (id: number, name: string): Job => ({
  id,
  mediaId: `m${id}`,
  kind: 'PROCESS',
  status: 'FAILED',
  attempts: 3,
  error: 'This file format can’t be read',
  originalFilename: name,
  ownerName: 'Alice',
  runAfter: '2026-12-19T14:00:00Z',
  updatedAt: '2026-12-19T14:00:00Z',
});
const page = (items: Job[]): JobPage => ({
  items,
  page: 0,
  size: 50,
  totalItems: items.length,
  totalPages: 1,
  counts: { FAILED: items.length, PENDING: 0, RUNNING: 0 },
});

const stats = (over: Partial<JobStats> = {}): JobStats => ({
  workers: 2,
  pending: 120,
  running: 2,
  failed: 2,
  doneLastHour: 61,
  doneLast24h: 900,
  failedLast24h: 38,
  byType: [{ type: 'PHOTO', count: 900, averageMs: 15200 }],
  averageStageMs: { download: 1200, raw_preview: 300, resize: 12000, upload: 900 },
  etaMinutes: 120,
  ...over,
});
const detail = (): JobDetail => ({
  id: 1,
  kind: 'PROCESS',
  status: 'FAILED',
  attempts: 1,
  error: 'This video can’t be read',
  runAfter: '2026-12-19T14:00:00Z',
  createdAt: '2026-12-19T13:00:00Z',
  updatedAt: '2026-12-19T14:00:00Z',
  mediaId: 'm1',
  originalFilename: 'a.mov',
  mediaType: 'VIDEO',
  mimeType: 'video/quicktime',
  sizeBytes: 190_822_405,
  mediaStatus: 'FAILED',
  ownerName: 'Alice',
  inTrash: false,
  scanId: 2,
  sourcePath: '2025/01/a.mov',
  history: [
    {
      attempt: 1,
      startedAt: '2026-12-19T13:59:00Z',
      finishedAt: '2026-12-19T14:00:00Z',
      outcome: 'FAILED',
      stage: 'probe',
      error: 'This video can’t be read',
      detail: '$ ffprobe -v error original\nexit code 1\nmoov atom not found',
      durationMs: 4200,
      timings: { download: 4000, verify: 150, probe: 50 },
      bytesDownloaded: 190_822_405,
      bytesUploaded: 0,
    },
  ],
});

describe('AdminJobsComponent', () => {
  it('shows failures with their reason and retries one or all', async () => {
    TestBed.configureTestingModule({
      imports: [AdminJobsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminJobsComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const list = `${URL}?status=FAILED&page=0&size=50`;
    http.expectOne(list).flush(page([job(1, 'a.jpg'), job(2, 'b.jpg')]));
    http.expectOne(`${URL}/stats`).flush(stats());
    await fixture.whenStable();
    expect(el.textContent).toContain('a.jpg');
    expect(el.textContent).toContain('about 2 h 0 min');
    expect(el.textContent).toContain('photos 15.2 s');
    expect(el.textContent).toContain('Resize 12.0 s');
    expect(el.textContent).toContain('This file format can’t be read');

    el.querySelector<HTMLButtonElement>('button[aria-label="Retry a.jpg"]')!.click();
    http.expectOne({ method: 'POST', url: `${URL}/1/retry` }).flush(null);
    http.expectOne(list).flush(page([job(2, 'b.jpg')]));
    http.expectOne(`${URL}/stats`).flush(stats());
    await fixture.whenStable();
    expect(el.textContent).toContain('a.jpg is queued again');

    fixture.componentInstance.retryAll();
    http.expectOne({ method: 'POST', url: `${URL}/retry` }).flush({ updated: 1 });
    http.expectOne(list).flush(page([]));
    http.expectOne(`${URL}/stats`).flush(stats({ pending: 0, running: 0 }));
    await fixture.whenStable();
    expect(el.textContent).toContain('1 job is queued again');
    expect(el.textContent).toContain('Nothing has failed');
    expect(el.textContent).toContain('Nothing waiting');
    http.verify();
  });

  it('opens a job’s details: source, every attempt, where it failed and the tool’s output', async () => {
    TestBed.configureTestingModule({
      imports: [AdminJobsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminJobsComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(`${URL}?status=FAILED&page=0&size=50`).flush(page([job(1, 'a.mov')]));
    http.expectOne(`${URL}/stats`).flush(stats({ etaMinutes: null, byType: [] }));
    await fixture.whenStable();

    const button = el.querySelector<HTMLButtonElement>('button[aria-label="Details of a.mov"]')!;
    button.click();
    http.expectOne(`${URL}/1`).flush(detail());
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('Video · video/quicktime · 191 MB');
    expect(el.textContent).toContain('Scan 2: 2025/01/a.mov');
    expect(el.textContent).toContain('Attempt 1');
    expect(el.textContent).toContain('Failed at read video');
    expect(el.textContent).toContain('Download 4.0 s · Check 0.1 s · Read video 0.1 s');
    expect(el.querySelector('pre')!.textContent).toContain('moov atom not found');

    button.click();
    await fixture.whenStable();
    expect(el.querySelector('pre')).toBeNull();
    http.verify();
  });
});
