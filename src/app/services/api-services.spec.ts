import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom, Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AdminGroupService } from './group.service';
import { AdminUserService, UserService } from './user.service';

const API = environment.apiUrl;

/** Each service method must hit the endpoint the photo-service controllers define. */
describe('API services', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function expectCall(
    call: Observable<unknown>,
    method: string,
    urlWithParams: string,
    body?: unknown,
  ) {
    const done = firstValueFrom(call);
    const req = http.expectOne((r) => r.urlWithParams === urlWithParams);
    expect(req.request.method).toBe(method);
    if (body !== undefined) {
      expect(req.request.body).toEqual(body);
    }
    req.flush(method === 'DELETE' ? null : {});
    await done;
  }

  it('current user and admin users', async () => {
    const me = TestBed.inject(UserService);
    await expectCall(me.getCurrentUser(), 'GET', `${API}/users/me`);
    await expectCall(
      me.changePassword({ currentPassword: 'old', newPassword: 'a-new-password' }),
      'PUT',
      `${API}/users/me/password`,
    );

    const admin = TestBed.inject(AdminUserService);
    await expectCall(admin.getUsers(), 'GET', `${API}/admin/users`);
    await expectCall(
      admin.createUser({ email: 'pat@example.com', displayName: 'Pat', role: 'USER' }),
      'POST',
      `${API}/admin/users`,
      { email: 'pat@example.com', displayName: 'Pat', role: 'USER' },
    );
    await expectCall(
      admin.updateUser(5, { displayName: 'Pat', role: 'USER', enabled: false }),
      'PUT',
      `${API}/admin/users/5`,
    );
    await expectCall(admin.deleteUser(5), 'DELETE', `${API}/admin/users/5`);
  });

  it('admin groups', async () => {
    const s = TestBed.inject(AdminGroupService);
    await expectCall(s.getGroups(), 'GET', `${API}/admin/groups`);
    await expectCall(
      s.createGroup({ name: 'Family', description: null }),
      'POST',
      `${API}/admin/groups`,
      { name: 'Family', description: null },
    );
    await expectCall(
      s.updateGroup(3, { name: 'Close family', description: 'Parents' }),
      'PUT',
      `${API}/admin/groups/3`,
      { name: 'Close family', description: 'Parents' },
    );
    await expectCall(s.setMembers(3, { userIds: [1, 2] }), 'PUT', `${API}/admin/groups/3/members`, {
      userIds: [1, 2],
    });
    await expectCall(s.deleteGroup(3), 'DELETE', `${API}/admin/groups/3`);
  });
});
