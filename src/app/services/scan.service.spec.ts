import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../environments/environment';
import { scan } from '../testing/api-fixtures';
import { AdminScanService } from './scan.service';

const API = `${environment.apiUrl}/admin/scans`;

describe('AdminScanService', () => {
  let http: HttpTestingController;
  let service: AdminScanService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(AdminScanService);
  });

  afterEach(() => http.verify());

  it('starts a scan with exactly the given fields', () => {
    service
      .startScan({ source: 'S3', bucket: 'old', prefix: 'phone/', targetOwnerId: 2 })
      .subscribe();
    const req = http.expectOne(API);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      source: 'S3',
      bucket: 'old',
      prefix: 'phone/',
      targetOwnerId: 2,
    });
    req.flush(scan(1));
  });

  it('pages items, optionally by classification', () => {
    service.getItems(3, 'NEW', 2, 100).subscribe();
    const req = http.expectOne((r) => r.url === `${API}/3/items`);
    expect(req.request.params.get('classification')).toBe('NEW');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('size')).toBe('100');
    req.flush({ items: [], page: 2, size: 100, totalItems: 0, totalPages: 0 });

    service.getItems(3, null, 0, 100).subscribe();
    const all = http.expectOne((r) => r.url === `${API}/3/items`);
    expect(all.request.params.has('classification')).toBe(false);
    all.flush({ items: [], page: 0, size: 100, totalItems: 0, totalPages: 0 });
  });

  it('imports selected or all items, and starts browser-scan uploads', () => {
    service.importItems(3, { itemIds: [5, 6] }).subscribe();
    expect(http.expectOne(`${API}/3/import`).request.body).toEqual({ itemIds: [5, 6] });
    service.importItems(3, { all: true }).subscribe();
    expect(http.expectOne(`${API}/3/import`).request.body).toEqual({ all: true });
    service.uploadItem(4, 9).subscribe();
    const upload = http.expectOne(`${API}/4/items/9/upload`);
    expect(upload.request.method).toBe('POST');
  });

  it('downloads the CSV as a blob and lists server folders', () => {
    service.downloadCsv(3, 'DUPLICATE_IN_SCAN').subscribe();
    const csv = http.expectOne((r) => r.url === `${API}/3/items.csv`);
    expect(csv.request.responseType).toBe('blob');
    expect(csv.request.params.get('classification')).toBe('DUPLICATE_IN_SCAN');

    service.getFolders('a/b').subscribe();
    expect(http.expectOne((r) => r.url === `${API}/folders`).request.params.get('path')).toBe(
      'a/b',
    );
  });
});
