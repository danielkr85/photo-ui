import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { SimilarPhoto } from '../../models/media.model';
import { AdminSimilarComponent } from './admin-similar.component';

const API = environment.apiUrl;

const photo = (id: string, width: number): SimilarPhoto => ({
  locked: false,
  id,
  originalFilename: `${id}.jpg`,
  title: null,
  sizeBytes: width * 100,
  mimeType: 'image/jpeg',
  width,
  height: width,
  takenAt: '2021-06-01T10:15:30Z',
  ownerId: 2,
  ownerName: 'Alice',
  thumbUrl: `https://bucket.example/${id}`,
});

describe('AdminSimilarComponent', () => {
  it('trashes copies but never the last photo of a group, and can undo', async () => {
    TestBed.configureTestingModule({
      imports: [AdminSimilarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminSimilarComponent);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http
      .expectOne(`${API}/admin/media/similar?distance=4`)
      .flush({ totalGroups: 1, groups: [{ photos: [photo('big', 4000), photo('small', 800)] }] });
    await fixture.whenStable();
    const button = (label: string) =>
      el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

    button('Delete small.jpg').click();
    const trash = http.expectOne(`${API}/media/bulk/trash`);
    expect(trash.request.body).toEqual({ mediaIds: ['small'] });
    trash.flush({ updated: 1 });
    await fixture.whenStable();
    expect(button('Delete big.jpg').disabled).toBe(true);

    button('Restore small.jpg').click();
    http.expectOne(`${API}/media/bulk/restore`).flush({ updated: 1 });
    await fixture.whenStable();
    expect(button('Delete big.jpg').disabled).toBe(false);
    http.verify();
  });
});
