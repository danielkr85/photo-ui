import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { Usage } from '../../models/usage.model';
import { AdminUsageComponent } from './admin-usage.component';

const GIB = 1024 ** 3;

const DEFAULTS = {
  storagePerGbMonth: 0.023,
  writePer1000: 0.005,
  readPer1000: 0.0004,
  transferOutPerGb: 0.09,
  freeTransferGb: 100,
  custom: false,
  updatedAt: null,
};

const usage = (): Usage => ({
  generatedAt: '2026-12-23T06:00:00Z',
  region: 'us-east-2',
  storage: {
    originals: { count: 1958, bytes: 60 * GIB },
    derivatives: { count: 3900, bytes: 2 * GIB },
    trash: { count: 1, bytes: 0 },
    totalBytes: 62 * GIB,
    estimatedMonthlyCost: 1.43,
  },
  periods: [
    {
      label: 'This month',
      from: '2026-12-01',
      to: '2026-12-23',
      writeRequests: 6000,
      readRequests: 4000,
      deleteRequests: 3,
      browserUploadParts: 2000,
      downloadedBytes: 85 * GIB,
      uploadedBytes: 1 * GIB,
      browserUploadedBytes: 60 * GIB,
      requestCost: 0.04,
      transferCost: 0,
    },
    {
      label: 'Last month',
      from: '2026-11-01',
      to: '2026-11-30',
      writeRequests: 0,
      readRequests: 0,
      deleteRequests: 0,
      browserUploadParts: 0,
      downloadedBytes: 0,
      uploadedBytes: 0,
      browserUploadedBytes: 0,
      requestCost: 0,
      transferCost: 0,
    },
  ],
  days: [
    {
      day: '2026-12-22',
      writeRequests: 8000,
      readRequests: 4000,
      downloadedBytes: 85 * GIB,
      uploadedBytes: 61 * GIB,
    },
    { day: '2026-12-23', writeRequests: 0, readRequests: 0, downloadedBytes: 0, uploadedBytes: 0 },
  ],
  prices: { ...DEFAULTS },
  defaults: { ...DEFAULTS },
});

describe('AdminUsageComponent', () => {
  it('shows storage, the month’s activity with costs, and the days with activity', async () => {
    TestBed.configureTestingModule({
      imports: [AdminUsageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminUsageComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(`${environment.apiUrl}/admin/usage`).flush(usage());
    await fixture.whenStable();

    const text = el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('62.0 GB');
    expect(text).toContain('up to $1.43');
    expect(text).toContain('85.0 GB of 100 GB');
    expect(text).toContain('8,000'); // writes this month include browser upload parts
    expect(text).toContain('$0.04');
    expect(text).toContain('$0.005 per 1,000 writes');
    expect(text).toContain('$0.0004 per 1,000 reads');
    expect(el.querySelectorAll('tbody tr').length).toBe(3 + 6 + 1); // only the active day
    expect(el.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('85');
    http.verify();
  });

  it('edits the prices, sending every one, and resets them to the defaults', async () => {
    TestBed.configureTestingModule({
      imports: [AdminUsageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminUsageComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(`${environment.apiUrl}/admin/usage`).flush(usage());
    await fixture.whenStable();
    expect(el.textContent).toContain('AWS list prices');

    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent!.includes('Edit prices'),
    )!;
    button.click();
    await fixture.whenStable();
    const storage = el.querySelector<HTMLInputElement>('#price-storagePerGbMonth')!;
    expect(storage.value).toBe('0.023');
    storage.value = '0.0125';
    storage.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    const put = http.expectOne({ method: 'PUT', url: `${environment.apiUrl}/admin/usage/prices` });
    expect(put.request.body).toEqual({
      storagePerGbMonth: 0.0125,
      writePer1000: 0.005,
      readPer1000: 0.0004,
      transferOutPerGb: 0.09,
      freeTransferGb: 100,
    });
    const custom = usage();
    custom.prices = {
      ...custom.prices,
      storagePerGbMonth: 0.0125,
      custom: true,
      updatedAt: '2026-12-23T07:00:00Z',
    };
    put.flush(custom);
    await fixture.whenStable();
    expect(el.querySelector('form')).toBeNull();
    expect(el.textContent).toContain('Your own prices');
    expect(el.textContent!.replace(/\s+/g, ' ')).toContain('Storage $0.0125 per GB a month');

    fixture.componentInstance.edit(custom.prices);
    fixture.componentInstance.resetPrices();
    http
      .expectOne({ method: 'DELETE', url: `${environment.apiUrl}/admin/usage/prices` })
      .flush(usage());
    await fixture.whenStable();
    expect(el.textContent).toContain('AWS list prices');
    http.verify();
  });

  it('puts the server’s message under a rejected price', async () => {
    TestBed.configureTestingModule({
      imports: [AdminUsageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminUsageComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(`${environment.apiUrl}/admin/usage`).flush(usage());
    await fixture.whenStable();
    fixture.componentInstance.edit(usage().prices);
    await fixture.whenStable();
    fixture.componentInstance.savePrices();
    http.expectOne(`${environment.apiUrl}/admin/usage/prices`).flush(
      {
        status: 400,
        message: 'Validation failed',
        fields: [{ field: 'writePer1000', message: 'Write price looks too high' }],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await fixture.whenStable();
    expect(el.textContent).toContain('Write price looks too high');
    expect(el.querySelector('form')).not.toBeNull();
  });

  it('shows the error when loading fails', async () => {
    TestBed.configureTestingModule({
      imports: [AdminUsageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminUsageComponent);
    fixture.detectChanges();
    http
      .expectOne(`${environment.apiUrl}/admin/usage`)
      .flush({ status: 403, message: 'Access denied' }, { status: 403, statusText: 'Forbidden' });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Access denied');
  });
});
