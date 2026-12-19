import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { group, user, validationError } from '../../testing/api-fixtures';
import { AdminGroupsComponent } from './admin-groups.component';

const API = environment.apiUrl;
const ALICE = user(2, 'Alice');
const BOB = user(3, 'Bob');

describe('AdminGroupsComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdminGroupsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function load(groups = [group(1, 'Family', [ALICE])]) {
    const fixture = TestBed.createComponent(AdminGroupsComponent);
    fixture.detectChanges();
    http.expectOne(`${API}/admin/groups`).flush(groups);
    http.expectOne(`${API}/admin/users`).flush([BOB, ALICE]);
    await fixture.whenStable();
    return {
      fixture,
      component: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  it('lists groups with their members', async () => {
    const { el } = await load();
    expect(el.querySelector('tbody')?.textContent).toContain('Family');
    expect(el.querySelector('tbody')?.textContent).toContain('Alice');
  });

  it('shows an empty state without groups', async () => {
    const { el } = await load([]);
    expect(el.textContent).toContain('No groups yet');
  });

  it('creates a group, then sets the ticked members', async () => {
    const { component, fixture } = await load([]);
    component.openCreate();
    component.form.setValue({ name: '  Friends ', description: '   ' });
    component.toggleMember(BOB.id, true);
    component.toggleMember(ALICE.id, true);
    component.save();

    const create = http.expectOne(`${API}/admin/groups`);
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({ name: 'Friends', description: null });
    create.flush(group(7, 'Friends'));

    const members = http.expectOne(`${API}/admin/groups/7/members`);
    expect(members.request.method).toBe('PUT');
    expect(members.request.body).toEqual({ userIds: [2, 3] });
    members.flush(group(7, 'Friends', [ALICE, BOB]));

    await fixture.whenStable();
    expect(component.mode().kind).toBe('closed');
    expect(component.groups().map((g) => g.members.length)).toEqual([2]);
  });

  it('skips the member call when the members did not change', async () => {
    const { component } = await load();
    component.openEdit(component.groups()[0]);
    component.form.controls.name.setValue('Close family');
    component.save();

    const update = http.expectOne(`${API}/admin/groups/1`);
    expect(update.request.method).toBe('PUT');
    expect(update.request.body).toEqual({ name: 'Close family', description: null });
    update.flush(group(1, 'Close family', [ALICE]));
    expect(component.mode().kind).toBe('closed');
  });

  it('puts server validation messages on the form', async () => {
    const { component } = await load([]);
    component.openCreate();
    component.form.setValue({ name: 'Family', description: '' });
    component.save();

    http
      .expectOne(`${API}/admin/groups`)
      .flush(validationError([{ field: 'name', message: 'Name is too long' }]), {
        status: 400,
        statusText: 'Bad Request',
      });
    expect(component.form.controls.name.errors?.['server']).toBe('Name is too long');
    expect(component.mode().kind).toBe('create');
  });

  it('keeps the form open in edit mode when only the member update fails', async () => {
    const { component } = await load([]);
    component.openCreate();
    component.form.setValue({ name: 'Friends', description: '' });
    component.toggleMember(BOB.id, true);
    component.save();

    http.expectOne(`${API}/admin/groups`).flush(group(7, 'Friends'));
    http
      .expectOne(`${API}/admin/groups/7/members`)
      .flush(
        { status: 404, message: 'User not found with ID: 3' },
        { status: 404, statusText: 'Not Found' },
      );

    expect(component.mode().kind).toBe('edit');
    expect(component.formError()).toBe('User not found with ID: 3');
    expect(component.groups().map((g) => g.name)).toEqual(['Friends']);
  });
});
