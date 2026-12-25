import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { UserRole } from '../../models/auth.model';
import { AuthService } from '../../services/auth.service';
import { album, albumItem, mediaElement, user } from '../../testing/api-fixtures';
import { TEST_USER, tokens } from '../../testing/auth-fixtures';
import { AlbumEditorStore } from './album-editor.store';
import { AlbumSharingComponent } from './album-sharing.component';

const API = environment.apiUrl;
const EXPIRES = '2027-12-25T12:00:00Z';

describe('AlbumSharingComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        AlbumEditorStore,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const vera = user(9, 'Vera', { role: 'ALBUM_VIEWER', linkExpiresAt: EXPIRES });
  const bob = user(5, 'Bob');
  const shared = album('a1', [[]], {
    sharing: {
      groups: [],
      users: [
        { id: 9, name: 'Vera' },
        { id: 5, name: 'Bob' },
      ],
    },
  });

  function show(role: UserRole, prepare = (store: AlbumEditorStore) => store.updateFacts(shared)) {
    TestBed.inject(AuthService).login({ email: 'me@example.com', password: 'x' }).subscribe();
    http.expectOne(`${API}/auth/login`).flush(tokens('access', undefined, { ...TEST_USER, role }));
    prepare(TestBed.inject(AlbumEditorStore));
    const fixture = TestBed.createComponent(AlbumSharingComponent);
    fixture.detectChanges();
    http.expectOne(`${API}/albums/sharing-options`).flush({
      groups: [{ id: 3, name: 'Family' }],
      users: [
        { id: 5, name: 'Bob' },
        { id: 9, name: 'Vera' },
      ],
    });
    if (role === 'ADMIN') {
      http.expectOne(`${API}/admin/users`).flush([vera, bob]);
    }
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const click = (text: string) => {
      [...root.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!.click();
      fixture.detectChanges();
    };
    return { fixture, root, click };
  }

  it('leaves links to admins', () => {
    expect(show('USER').root.querySelector('app-album-links')).toBeNull();
  });

  it('creates a link for someone new, and keeps ticks that are not saved yet', () => {
    const { fixture, root, click } = show('ADMIN');
    root.querySelector<HTMLElement>('#share-group-3')!.click();
    const name = root.querySelector<HTMLInputElement>('#guestName')!;
    click('Create link'); // without a name nothing is sent
    name.value = ' Grandma ';
    name.dispatchEvent(new Event('input'));
    click('Create link');

    const req = http.expectOne(`${API}/admin/albums/a1/guests`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ displayName: 'Grandma' });
    const users = [...shared.sharing!.users, { id: 12, name: 'Grandma' }];
    req.flush({
      album: { ...shared, sharing: { groups: [], users } },
      link: { userId: 12, token: 'secret', expiresAt: EXPIRES },
    });
    const grandma = user(12, 'Grandma', {
      role: 'ALBUM_VIEWER',
      email: null,
      linkExpiresAt: EXPIRES,
    });
    http.expectOne(`${API}/admin/users`).flush([vera, bob, grandma]);
    fixture.detectChanges();

    expect(root.querySelector<HTMLInputElement>('#madeLink')!.value).toBe(
      `${location.origin}/open/a1#secret`,
    );
    expect(root.querySelector<HTMLInputElement>('#share-user-12')!.checked).toBe(true);
    expect(root.querySelector<HTMLInputElement>('#share-group-3')!.checked).toBe(true);
    expect(root.textContent).toContain('Save sharing');
    const people = [...root.querySelectorAll('app-album-links li')].map((li) => li.textContent);
    expect(people.length).toBe(2); // not Bob, who has a library
    expect(people[0]).toContain('Grandma');
  });

  it('shows items of others to everyone with the album, and hides them again', () => {
    const { fixture, root, click } = show('ADMIN', (store) => {
      const pages = [
        [mediaElement('e1', 'm1'), mediaElement('e2', 'm2'), mediaElement('e3', 'm3')],
      ];
      store.open(album('a1', pages, { items: items(false), sharing: shared.sharing }));
    });
    root.querySelector<HTMLElement>('#share-group-3')!.click(); // not saved yet
    expect(root.textContent).toContain('2 photos by Abigail: hidden here');
    click('Show to everyone with this album');
    const req = http.expectOne(`${API}/admin/albums/a1/opened-items`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ mediaIds: ['m2', 'm3'], opened: true });
    req.flush({ ...shared, items: items(true) });
    fixture.detectChanges();
    expect(root.textContent).toContain('2 photos by Abigail: shown to everyone');
    expect(root.querySelector<HTMLInputElement>('#share-group-3')!.checked).toBe(true);

    click('Hide again');
    const hide = http.expectOne(`${API}/admin/albums/a1/opened-items`);
    expect(hide.request.body).toEqual({ mediaIds: ['m2', 'm3'], opened: false });
    hide.flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(root.textContent).toContain('shown to everyone');
    expect(root.querySelector('.alert-danger')).not.toBeNull();
  });

  const items = (opened: boolean) => [
    albumItem('m1'),
    albumItem('m2', { opened, ownerName: 'Abigail' }),
    albumItem('m3', { opened, ownerName: 'Abigail' }),
  ];

  it('replaces and cancels a link after asking', () => {
    const { fixture, root, click } = show('ADMIN');
    click('New link');
    click('Keep it');
    click('New link');
    click('Replace link');
    const replace = http.expectOne(`${API}/admin/users/9/link`);
    expect(replace.request.method).toBe('POST');
    replace.flush({ userId: 9, token: 'other', expiresAt: EXPIRES });
    fixture.detectChanges();
    expect(root.querySelector<HTMLInputElement>('#madeLink')!.value).toContain('/open/a1#other');

    click('Cancel link');
    expect(root.textContent).toContain('signs them out on every device');
    click('Cancel link');
    const cancel = http.expectOne(`${API}/admin/users/9/link`);
    expect(cancel.request.method).toBe('DELETE');
    cancel.flush(null);
    fixture.detectChanges();
    expect(root.querySelector('app-album-links li')!.textContent).toContain('No link');
    expect(root.querySelector('#madeLink')).toBeNull();
  });
});
