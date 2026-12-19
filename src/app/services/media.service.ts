import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  BulkTagsRequest,
  MediaDetail,
  MediaFilter,
  MediaPage,
  MediaTagsRequest,
  MediaUpdateRequest,
} from '../models/media.model';

/** The library. The server applies the visibility rules; changes are owner-only (403 otherwise). */
@Injectable({ providedIn: 'root' })
export class MediaService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/media`;

  /** One page, newest first. 400 for a malformed cursor. */
  getPage(filter: MediaFilter, cursor: string | null, size = 60): Observable<MediaPage> {
    let params = new HttpParams().set('size', size);
    if (cursor) {
      params = params.set('cursor', cursor);
    }
    if (filter.q?.trim()) {
      params = params.set('q', filter.q.trim());
    }
    if (filter.type) {
      params = params.set('type', filter.type);
    }
    if (filter.from) {
      params = params.set('from', filter.from);
    }
    if (filter.to) {
      params = params.set('to', filter.to);
    }
    if (filter.tags?.length) {
      params = params.set('tags', filter.tags.join(',')).set('tagMode', filter.tagMode ?? 'any');
    }
    if (filter.owner) {
      params = params.set('owner', filter.owner);
    }
    if (filter.untagged) {
      params = params.set('untagged', true);
    }
    return this.http.get<MediaPage>(this.baseUrl, { params });
  }

  /** 404 if it doesn't exist or isn't visible to the caller. */
  getMedia(id: string): Observable<MediaDetail> {
    return this.http.get<MediaDetail>(`${this.baseUrl}/${id}`);
  }

  /** Owner only. */
  updateMedia(id: string, request: MediaUpdateRequest): Observable<MediaDetail> {
    return this.http.patch<MediaDetail>(`${this.baseUrl}/${id}`, request);
  }

  /** Owner only; replaces all tags. 404 for an unknown tag. */
  setTags(id: string, request: MediaTagsRequest): Observable<MediaDetail> {
    return this.http.put<MediaDetail>(`${this.baseUrl}/${id}/tags`, request);
  }

  /** Owner of every item only; all-or-nothing. */
  bulkTags(request: BulkTagsRequest): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.baseUrl}/bulk/tags`, request);
  }
}
