import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { group, tag, user } from '../../testing/api-fixtures';
import { AdminTagsComponent } from './admin-tags.component';

const API = environment.apiUrl;

describe('AdminTagsComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdminTagsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function load() {
    const fixture = TestBed.createComponent(AdminTagsComponent);
    fixture.detectChanges();
    http
      .expectOne(`${API}/tags`)
      .flush([tag(1, 'Beach'), tag(2, 'Family', [{ id: 3, name: 'Relatives' }])]);
    http
      .expectOne(`${API}/admin/groups`)
      .flush([group(3, 'Relatives', [user(2, 'Alice')]), group(4, 'Friends')]);
    await fixture.whenStable();
    return {
      fixture,
      component: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  it('lists tags with who they are shared with', async () => {
    const { el } = await load();
    expect(el.textContent).toContain('Not shared');
    expect(el.textContent).toContain('Shared with Relatives');
  });

  it('replaces the grants without renaming when only groups change', async () => {
    const { component, fixture } = await load();
    const family = component.tags()[1];
    component.edit(family);
    component.toggleGroup(4, true);
    component.toggleGroup(3, false);
    component.save(family);
    const req = http.expectOne(`${API}/admin/tags/2/grants`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ groupIds: [4] });
    req.flush(tag(2, 'Family', [{ id: 4, name: 'Friends' }]));
    await fixture.whenStable();
    expect(component.editing()).toBeNull();
    expect(component.tags()[1].sharedWith).toEqual([{ id: 4, name: 'Friends' }]);
  });

  it('renames, then shares', async () => {
    const { component } = await load();
    const beach = component.tags()[0];
    component.edit(beach);
    component.form.setValue({ name: ' Seaside ' });
    component.toggleGroup(3, true);
    component.save(beach);
    const rename = http.expectOne(`${API}/admin/tags/1`);
    expect(rename.request.body).toEqual({ name: 'Seaside' });
    rename.flush(tag(1, 'Seaside'));
    const grants = http.expectOne(`${API}/admin/tags/1/grants`);
    expect(grants.request.body).toEqual({ groupIds: [3] });
    grants.flush(tag(1, 'Seaside', [{ id: 3, name: 'Relatives' }]));
  });

  it('shows a name clash under the field', async () => {
    const { component } = await load();
    const beach = component.tags()[0];
    component.edit(beach);
    component.form.setValue({ name: 'Family' });
    component.save(beach);
    http
      .expectOne(`${API}/admin/tags/1`)
      .flush(
        { message: "A tag named 'Family' already exists", status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    expect(component.formError()).toContain('already exists');
    expect(component.saving()).toBe(false);
  });
});
