import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom, Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AlbumService } from './album.service';
import { AdminGroupService } from './group.service';
import { MediaService } from './media.service';
import { AdminTagService, TagService } from './tag.service';
import { UploadService } from './upload.service';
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

  it('media library', async () => {
    const media = TestBed.inject(MediaService);
    await expectCall(media.getPage({}, null), 'GET', `${API}/media?size=60`);
    await expectCall(
      media.getPage(
        {
          q: '  beach ',
          from: '2021-01-01',
          to: '2021-12-31',
          tags: [3, 4],
          tagMode: 'all',
          owner: 'me',
          untagged: true,
        },
        'CURSOR',
        30,
      ),
      'GET',
      `${API}/media?size=30&cursor=CURSOR&q=beach&from=2021-01-01&to=2021-12-31&tags=3,4&tagMode=all&owner=me&untagged=true`,
    );
    await expectCall(media.getMedia('abc'), 'GET', `${API}/media/abc`);
    await expectCall(
      media.updateMedia('abc', { title: 'Sunset', description: null }),
      'PATCH',
      `${API}/media/abc`,
      { title: 'Sunset', description: null },
    );
    await expectCall(media.setTags('abc', { tagIds: [1, 2] }), 'PUT', `${API}/media/abc/tags`, {
      tagIds: [1, 2],
    });
    await expectCall(
      media.bulkTags({ mediaIds: ['a', 'b'], add: [1], remove: [] }),
      'POST',
      `${API}/media/bulk/tags`,
      { mediaIds: ['a', 'b'], add: [1], remove: [] },
    );
  });

  it('tags and admin tags', async () => {
    const tags = TestBed.inject(TagService);
    await expectCall(tags.getTags(), 'GET', `${API}/tags`);
    await expectCall(tags.createTag({ name: 'Beach' }), 'POST', `${API}/tags`, { name: 'Beach' });

    const admin = TestBed.inject(AdminTagService);
    await expectCall(admin.renameTag(4, { name: 'Sea' }), 'PUT', `${API}/admin/tags/4`, {
      name: 'Sea',
    });
    await expectCall(admin.setGrants(4, { groupIds: [3] }), 'PUT', `${API}/admin/tags/4/grants`, {
      groupIds: [3],
    });
    await expectCall(admin.deleteTag(4), 'DELETE', `${API}/admin/tags/4`);
  });

  it('uploads', async () => {
    const uploads = TestBed.inject(UploadService);
    const start = {
      filename: 'a.jpg',
      size: 10,
      mimeType: 'image/jpeg',
      sha256: 'ab'.repeat(32),
      lastModified: null,
    };
    await expectCall(uploads.startUpload(start), 'POST', `${API}/uploads`, start);
    await expectCall(
      uploads.completeUpload('m1', { parts: [{ partNumber: 1, etag: '"e1"' }] }),
      'POST',
      `${API}/uploads/m1/complete`,
      { parts: [{ partNumber: 1, etag: '"e1"' }] },
    );
    await expectCall(uploads.abortUpload('m1'), 'DELETE', `${API}/uploads/m1`);
  });

  it('PUTs upload parts to the presigned URL and returns the ETag', async () => {
    const uploads = TestBed.inject(UploadService);
    const url = 'https://bucket.example/originals/m1.jpg?partNumber=1&uploadId=u&X-Amz-Signature=s';
    const chunk = new Blob(['hello']);
    const events: unknown[] = [];
    const done = new Promise<void>((resolve, reject) =>
      uploads.putPart(url, chunk).subscribe({
        next: (e) => events.push(e),
        complete: resolve,
        error: reject,
      }),
    );
    const req = http.expectOne(url);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toBe(chunk);
    req.flush('', { headers: { ETag: '"etag-1"' } });
    await done;
    expect(events).toEqual([{ kind: 'done', etag: '"etag-1"' }]);
  });

  it('fails a part whose response has no ETag (bucket CORS must expose it)', async () => {
    const uploads = TestBed.inject(UploadService);
    const result = firstValueFrom(uploads.putPart('https://bucket.example/p', new Blob(['x'])));
    http.expectOne('https://bucket.example/p').flush('');
    await expect(result).rejects.toThrow('ETag');
  });

  it('albums', async () => {
    const albums = TestBed.inject(AlbumService);
    await expectCall(albums.getAlbums(), 'GET', `${API}/albums`);
    await expectCall(albums.getAlbum('a'), 'GET', `${API}/albums/a`);
    await expectCall(albums.getSharingOptions(), 'GET', `${API}/albums/sharing-options`);
    await expectCall(albums.deleteAlbum('a'), 'DELETE', `${API}/albums/a`);
    await expectCall(albums.deleteSong('a', 's'), 'DELETE', `${API}/albums/a/songs/s`);
    const sharing = { groupIds: [1], userIds: [] };
    await expectCall(albums.setSharing('a', sharing), 'PUT', `${API}/albums/a/sharing`, sharing);
  });

  it('sends songs to storage in parts', () => {
    const events: unknown[] = [];
    const file = new File(['0123456789'], 'Our song.mp3');
    TestBed.inject(AlbumService)
      .uploadSong('a', file)
      .subscribe((e) => events.push(e));
    const start = http.expectOne(`${API}/albums/a/songs`);
    expect(start.request.body).toEqual({ filename: 'Our song.mp3', size: 10 });
    const parts = [1, 2].map((partNumber) => ({
      partNumber,
      url: `https://s3.example/${partNumber}`,
    }));
    start.flush({ songId: 's', partSize: 6, parts, expiresAt: '' });
    for (const [n, size] of [
      [1, 6],
      [2, 4],
    ]) {
      const put = http.expectOne(`https://s3.example/${n}`);
      expect((put.request.body as Blob).size).toBe(size);
      put.flush('', { headers: { ETag: `"e${n}"` } });
    }
    const complete = http.expectOne(`${API}/albums/a/songs/s/complete`);
    expect(complete.request.body).toEqual({
      parts: [
        { partNumber: 1, etag: '"e1"' },
        { partNumber: 2, etag: '"e2"' },
      ],
    });
    complete.flush({ id: 'a' });
    expect(events.at(-1)).toEqual({ kind: 'done', album: { id: 'a' } });
  });
});
