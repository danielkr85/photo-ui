import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { concat, concatMap, defer, filter, from, map, Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  Album,
  AlbumCreateRequest,
  AlbumGuest,
  AlbumSharing,
  AlbumSharingRequest,
  AlbumSummary,
  AlbumUpdateRequest,
  SongUploadStart,
} from '../models/album.model';
import { UploadCompleteRequest } from '../models/upload.model';
import { UploadService } from './upload.service';

/** Part of a song sent (0 to 1), then the album with the song in it. */
export type SongUploadEvent = { kind: 'progress'; done: number } | { kind: 'done'; album: Album };

/** Themed albums. Everyone sees the ones shared with them; the rest takes the USER or ADMIN role. */
@Injectable({ providedIn: 'root' })
export class AlbumService {
  private readonly http = inject(HttpClient);
  private readonly uploads = inject(UploadService);
  private readonly baseUrl = `${environment.apiUrl}/albums`;

  /** Latest change first. */
  getAlbums(): Observable<AlbumSummary[]> {
    return this.http.get<AlbumSummary[]>(this.baseUrl);
  }

  /** 404 if it doesn't exist or isn't shared with the caller. */
  getAlbum(id: string): Observable<Album> {
    return this.http.get<Album>(`${this.baseUrl}/${id}`);
  }

  createAlbum(request: AlbumCreateRequest): Observable<Album> {
    return this.http.post<Album>(this.baseUrl, request);
  }

  /** Owner or admin; replaces the content. 409 if the album changed since `version`. */
  updateAlbum(id: string, request: AlbumUpdateRequest): Observable<Album> {
    return this.http.put<Album>(`${this.baseUrl}/${id}`, request);
  }

  /** Owner or admin. The photos and videos stay in the library; uploaded songs are removed. */
  deleteAlbum(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }

  /** The groups and people albums can be shared with. */
  getSharingOptions(): Observable<AlbumSharing> {
    return this.http.get<AlbumSharing>(`${this.baseUrl}/sharing-options`);
  }

  /** Owner or admin; replaces who sees the album. */
  setSharing(id: string, request: AlbumSharingRequest): Observable<Album> {
    return this.http.put<Album>(`${this.baseUrl}/${id}/sharing`, request);
  }

  /** ADMIN only: shares the album with someone new, who gets an albums-only account and a personal link. */
  addGuest(id: string, displayName: string): Observable<AlbumGuest> {
    return this.http.post<AlbumGuest>(`${environment.apiUrl}/admin/albums/${id}/guests`, {
      displayName,
    });
  }

  /** ADMIN only: shows other people's items to everyone this album is shared with, or hides them again. */
  openItems(id: string, mediaIds: string[], opened: boolean): Observable<Album> {
    return this.http.put<Album>(`${environment.apiUrl}/admin/albums/${id}/opened-items`, {
      mediaIds,
      opened,
    });
  }

  deleteSong(id: string, songId: string): Observable<Album> {
    return this.http.delete<Album>(`${this.baseUrl}/${id}/songs/${songId}`);
  }

  /** Sends an MP3 or M4A straight to S3, a part at a time. 400 for other files or more than 50 MB. */
  uploadSong(id: string, file: File): Observable<SongUploadEvent> {
    return this.http
      .post<SongUploadStart>(`${this.baseUrl}/${id}/songs`, {
        filename: file.name,
        size: file.size,
      })
      .pipe(concatMap((start) => this.sendSong(id, file, start)));
  }

  private sendSong(id: string, file: File, start: SongUploadStart): Observable<SongUploadEvent> {
    const etags: UploadCompleteRequest['parts'] = [];
    const parts = from(start.parts).pipe(
      concatMap(({ partNumber, url }) => {
        const offset = (partNumber - 1) * start.partSize;
        const sent = this.uploads.putPart(url, file.slice(offset, offset + start.partSize));
        return sent.pipe(
          tap((e) => e.kind === 'done' && etags.push({ partNumber, etag: e.etag })),
          filter((e) => e.kind === 'progress'),
          map((e): SongUploadEvent => ({
            kind: 'progress',
            done: Math.min(1, (offset + e.loaded) / file.size),
          })),
        );
      }),
    );
    const complete = defer(() =>
      this.http.post<Album>(`${this.baseUrl}/${id}/songs/${start.songId}/complete`, {
        parts: etags,
      }),
    ).pipe(map((album): SongUploadEvent => ({ kind: 'done', album })));
    return concat(parts, complete);
  }
}
