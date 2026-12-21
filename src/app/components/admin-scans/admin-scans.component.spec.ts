import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { scan, user } from '../../testing/api-fixtures';
import { TEST_USER } from '../../testing/auth-fixtures';
import { AuthService } from '../../services/auth.service';
import { BrowserScanService } from '../../services/browser-scan.service';
import { AdminScansComponent } from './admin-scans.component';

const API = environment.apiUrl;

describe('AdminScansComponent', () => {
  let http: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdminScansComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ ...TEST_USER, id: 1 }) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => http.verify());

  async function load() {
    const fixture = TestBed.createComponent(AdminScansComponent);
    fixture.detectChanges();
    http
      .expectOne(`${API}/admin/scans`)
      .flush([scan(4, { status: 'RUNNING', filesFound: 10, filesProcessed: 3 })]);
    http
      .expectOne(`${API}/admin/users`)
      .flush([user(1, 'Admin'), user(2, 'Alice'), user(3, 'Gone', { enabled: false })]);
    http
      .expectOne((r) => r.url === `${API}/admin/scans/folders`)
      .flush({ path: '', parent: null, folders: ['old-laptop', 'usb'] });
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      component: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  it('lists scans with progress and offers the server folders', async () => {
    const { el, component } = await load();
    expect(el.textContent).toContain('3 of 10 files');
    expect(el.textContent).toContain('old-laptop');
    expect(component.users().map((u) => u.displayName)).toEqual(['Admin', 'Alice']);
  });

  it('starts a server scan of the open folder for the chosen owner', async () => {
    const { component } = await load();
    component.openFolder('old-laptop');
    http
      .expectOne(
        (r) => r.url === `${API}/admin/scans/folders` && r.params.get('path') === 'old-laptop',
      )
      .flush({ path: 'old-laptop', parent: '', folders: [] });
    component.form.controls.targetOwnerId.setValue(2);
    component.start();
    const req = http.expectOne(`${API}/admin/scans`);
    expect(req.request.body).toEqual({ source: 'LOCAL', targetOwnerId: 2, root: 'old-laptop' });
    req.flush(scan(5));
    expect(router.navigate).toHaveBeenCalledWith(['/admin/scans', 5]);
  });

  it('starts an S3 scan with bucket and prefix only', async () => {
    const { component } = await load();
    component.form.patchValue({ source: 'S3', bucket: ' old-bucket ', prefix: 'phone/' });
    component.start();
    expect(http.expectOne(`${API}/admin/scans`).request.body).toEqual({
      source: 'S3',
      targetOwnerId: 1,
      bucket: 'old-bucket',
      prefix: 'phone/',
    });
  });

  it('starts a browser scan and hands the files to the browser scanner', async () => {
    const { component } = await load();
    const runner = TestBed.inject(BrowserScanService);
    const run = vi.spyOn(runner, 'run').mockResolvedValue();
    const file = new File(['x'], 'a.jpg');
    Object.defineProperty(file, 'webkitRelativePath', { value: 'Pictures/a.jpg' });
    component.form.controls.source.setValue('BROWSER');
    component.pickFolder({ files: [file], value: '' } as unknown as HTMLInputElement);
    component.start();
    const req = http.expectOne(`${API}/admin/scans`);
    expect(req.request.body).toEqual({ source: 'BROWSER', targetOwnerId: 1, root: 'Pictures' });
    req.flush(scan(6, { source: 'BROWSER', status: 'RUNNING' }));
    expect(run).toHaveBeenCalledWith(6, [{ path: 'a.jpg', file }]);
  });

  it('shows why the server folder list is unavailable', async () => {
    const fixture = TestBed.createComponent(AdminScansComponent);
    fixture.detectChanges();
    http.expectOne(`${API}/admin/scans`).flush([]);
    http.expectOne(`${API}/admin/users`).flush([user(1, 'Admin')]);
    http
      .expectOne((r) => r.url === `${API}/admin/scans/folders`)
      .flush(
        { status: 400, message: 'No import folder is mounted on the server (/import)' },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'No import folder is mounted',
    );
  });
});
