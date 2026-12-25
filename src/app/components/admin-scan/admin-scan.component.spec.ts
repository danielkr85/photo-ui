import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { TEST_USER } from '../../testing/auth-fixtures';
import { AuthService } from '../../services/auth.service';
import { environment } from '../../../environments/environment';
import { scan, scanItem } from '../../testing/api-fixtures';
import { BrowserScanService } from '../../services/browser-scan.service';
import { UploadQueueService } from '../../services/upload-queue.service';
import { Scan, ScanItem } from '../../models/scan.model';
import { AdminScanComponent } from './admin-scan.component';

const API = `${environment.apiUrl}/admin/scans`;

describe('AdminScanComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdminScanComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        // Signed in: the browser scanner forgets picked files on sign-out.
        { provide: AuthService, useValue: { user: signal(TEST_USER) } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: '3' }) } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function load(s: Scan, items: ScanItem[]) {
    const fixture = TestBed.createComponent(AdminScanComponent);
    fixture.detectChanges();
    http.expectOne(`${API}/3`).flush(s);
    http
      .expectOne((r) => r.url === `${API}/3/items`)
      .flush({ items, page: 0, size: 100, totalItems: items.length, totalPages: 1 });
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      component: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  const items = [
    scanItem(1, '2019/sunset.jpg'),
    scanItem(2, 'backup/sunset.jpg', {
      classification: 'DUPLICATE_IN_SCAN',
      matchedItemId: 1,
      matchedPath: '2019/sunset.jpg',
    }),
    scanItem(3, '2019/old.jpg', { importStatus: 'IMPORTED', importedMediaId: 'm3' }),
  ];

  it('shows the report with duplicates and import state', async () => {
    const { el, component } = await load(scan(3), items);
    expect(el.textContent).toContain('Same as 2019/sunset.jpg');
    expect(el.textContent).not.toContain('trash');
    expect(el.textContent).toContain('Imported');
    // Only NEW items not yet imported can be selected.
    expect(component.importable().map((i) => i.id)).toEqual([1]);
  });

  it('shows what a Google Takeout says about a file', async () => {
    const { el } = await load(
      scan(3, { classifications: { ...scan(3).classifications, TRASHED: 1 } }),
      [
        scanItem(1, 'a.jpg', {
          takenAt: '2015-07-04T12:00:00Z',
          takenAtSource: 'TAKEOUT',
          latitude: 52.1,
          longitude: 4.3,
          description: 'At the lake',
        }),
        scanItem(2, 'b.jpg', { classification: 'TRASHED' }),
      ],
    );
    expect(el.textContent).toContain('date in Google Photos');
    expect(el.textContent).toContain('with location');
    expect(el.textContent).toContain('At the lake');
    expect(el.querySelector('[role=tablist]')!.textContent).toContain("In Google's trash");
  });

  it('shows the file a running scan is reading and counts it in the bar', async () => {
    const { el, component, fixture } = await load(
      scan(3, {
        source: 'S3',
        status: 'RUNNING',
        filesFound: 2,
        filesProcessed: 0,
        finishedAt: null,
        reading: {
          path: 'year=2018/month=12/day=25/big.mp4',
          bytesRead: 400_000_000,
          size: 1_000_000_000,
          startedAt: '2026-12-23T16:00:00Z',
        },
      }),
      [],
    );
    expect(el.textContent).toContain('Checked 0 of 2 files.');
    expect(el.textContent).toMatch(/Reading\s+big\.mp4:/);
    expect(el.textContent).toContain('(40%)');
    // Half the bar per file: 0 done plus 40% of the second.
    expect(component.percent()).toBe(20);
    fixture.destroy();
  });

  it('imports the selected items of a server scan', async () => {
    const { component } = await load(scan(3), items);
    component.toggle(items[0], true);
    component.importSelected(false);
    const req = http.expectOne(`${API}/3/import`);
    expect(req.request.body).toEqual({ itemIds: [1] });
    req.flush({ queued: 1, skipped: 0 });
    http.expectOne(`${API}/3`).flush(
      scan(3, {
        imports: { queued: 1, uploading: 0, imported: 0, withoutPreview: 0, failed: 0 },
      }),
    );
    http
      .expectOne((r) => r.url === `${API}/3/items`)
      .flush({ items, page: 0, size: 100, totalItems: 3, totalPages: 1 });
    expect(component.message()?.text).toBe('1 file queued for import.');
  });

  it('switches tabs by classification', async () => {
    const { component } = await load(scan(3), items);
    component.showTab('DUPLICATE_IN_SCAN');
    const req = http.expectOne((r) => r.url === `${API}/3/items`);
    expect(req.request.params.get('classification')).toBe('DUPLICATE_IN_SCAN');
    expect(req.request.params.get('page')).toBe('0');
    req.flush({ items: [items[1]], page: 0, size: 100, totalItems: 1, totalPages: 1 });
  });

  it('uploads the new files of a browser scan from the picked folder', async () => {
    const file = new File(['hello world'], 'sunset.jpg');
    TestBed.inject(BrowserScanService).attach(3, [{ path: '2019/sunset.jpg', file }]);
    const add = vi.spyOn(TestBed.inject(UploadQueueService), 'addScanImports').mockReturnValue(1);
    const { component } = await load(scan(3, { source: 'BROWSER', root: 'Pictures' }), items);
    component.toggle(items[0], true);
    await component.uploadSelected(false);
    expect(add).toHaveBeenCalledWith([
      { file, scanImport: { scanId: 3, itemId: 1, sha256: items[0].sha256 } },
    ]);
    expect(component.message()?.text).toBe('1 file added to the upload queue.');
  });

  it('asks for the folder again when this tab no longer has the files', async () => {
    const { el } = await load(scan(3, { source: 'BROWSER', root: 'Pictures' }), items);
    expect(el.textContent).toContain('choose the same folder again');
  });
});
