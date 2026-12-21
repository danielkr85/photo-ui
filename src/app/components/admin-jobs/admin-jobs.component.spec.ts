import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { Job, JobPage } from '../../models/job.model';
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

describe('AdminJobsComponent', () => {
  it('shows failures with their reason and retries one or all', async () => {
    TestBed.configureTestingModule({
      imports: [AdminJobsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminJobsComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const list = `${URL}?status=FAILED&page=0&size=50`;
    http.expectOne(list).flush(page([job(1, 'a.jpg'), job(2, 'b.jpg')]));
    await fixture.whenStable();
    expect(el.textContent).toContain('a.jpg');
    expect(el.textContent).toContain('This file format can’t be read');

    el.querySelector<HTMLButtonElement>('button[aria-label="Retry a.jpg"]')!.click();
    http.expectOne({ method: 'POST', url: `${URL}/1/retry` }).flush(null);
    http.expectOne(list).flush(page([job(2, 'b.jpg')]));
    await fixture.whenStable();
    expect(el.textContent).toContain('a.jpg is queued again');

    fixture.componentInstance.retryAll();
    http.expectOne({ method: 'POST', url: `${URL}/retry` }).flush({ updated: 1 });
    http.expectOne(list).flush(page([]));
    await fixture.whenStable();
    expect(el.textContent).toContain('1 job is queued again');
    expect(el.textContent).toContain('Nothing has failed');
    http.verify();
  });
});
