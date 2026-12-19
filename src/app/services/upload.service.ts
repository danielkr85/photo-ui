import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpEvent, HttpEventType } from '@angular/common/http';
import { filter, map, Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { MediaDetail } from '../models/media.model';
import { UploadCompleteRequest, UploadRequest, UploadStart } from '../models/upload.model';

/** Progress of one part PUT, then its ETag once S3 has stored it. */
export type PartEvent = { kind: 'progress'; loaded: number } | { kind: 'done'; etag: string };

/** Browser-to-S3 uploads. The API only starts and finishes them; the bytes go straight to the bucket. */
@Injectable({ providedIn: 'root' })
export class UploadService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/uploads`;

  /** 409 (+ `existingMediaId` if visible) for a file already in the library; 400 for unsupported types. */
  startUpload(request: UploadRequest): Observable<UploadStart> {
    return this.http.post<UploadStart>(this.baseUrl, request);
  }

  /** Queues processing. 400 if a part or ETag is wrong (the upload stays open) or it was already completed. */
  completeUpload(mediaId: string, request: UploadCompleteRequest): Observable<MediaDetail> {
    return this.http.post<MediaDetail>(`${this.baseUrl}/${mediaId}/complete`, request);
  }

  /** Abandons an unfinished upload (owner only). */
  abortUpload(mediaId: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${mediaId}`);
  }

  /**
   * PUTs one chunk to its presigned S3 URL. The URL is not under `environment.apiUrl`, so the auth interceptor
   * leaves it alone: S3 rejects requests carrying an Authorization header next to a presigned signature.
   */
  putPart(url: string, chunk: Blob): Observable<PartEvent> {
    return this.http
      .put(url, chunk, { observe: 'events', reportProgress: true, responseType: 'text' })
      .pipe(
        filter(
          (e: HttpEvent<string>) =>
            e.type === HttpEventType.UploadProgress || e.type === HttpEventType.Response,
        ),
        map((e): PartEvent => {
          if (e.type === HttpEventType.UploadProgress) {
            return { kind: 'progress', loaded: e.loaded };
          }
          const etag = e.type === HttpEventType.Response ? e.headers.get('ETag') : null;
          if (!etag) {
            // The bucket's CORS rules must expose ETag (photo-database/aws/cors.json).
            throw new Error('The storage service did not return an ETag');
          }
          return { kind: 'done', etag };
        }),
      );
  }
}
