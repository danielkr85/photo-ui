import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  BulkTagsRequest,
  MediaDaysPage,
  MediaDetail,
  MediaFacets,
  MediaFilter,
  MediaPage,
  MediaSummary,
  MediaTagsRequest,
  MediaUpdateRequest,
  SimilarPhotos,
  TimelineMonth,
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
    return this.http.get<MediaPage>(this.baseUrl, { params: withFilter(params, filter) });
  }

  /**
   * The library a day at a time: per day the count and a stable sample of `sample` items. `cursor` is a day
   * (yyyy-MM-dd): only older days come back. 400 for a malformed cursor or out-of-range sizes.
   */
  getDays(
    filter: MediaFilter,
    cursor: string | null,
    days = 10,
    sample = 8,
  ): Observable<MediaDaysPage> {
    let params = new HttpParams().set('days', days).set('sample', sample);
    if (cursor) {
      params = params.set('cursor', cursor);
    }
    return this.http.get<MediaDaysPage>(`${this.baseUrl}/days`, {
      params: withFilter(params, filter),
    });
  }

  /** Current summaries of up to 100 items; those the caller can't see (or in the trash) are left out. */
  getSummaries(ids: string[]): Observable<MediaSummary[]> {
    return this.http.get<MediaSummary[]>(`${this.baseUrl}/summaries`, {
      params: new HttpParams().set('ids', ids.join(',')),
    });
  }

  /** The ids of every item matching the filters that is the caller's own (so can be tagged), newest first. */
  getOwnIds(filter: MediaFilter): Observable<string[]> {
    return this.http.get<string[]>(`${this.baseUrl}/ids`, {
      params: withFilter(new HttpParams(), filter),
    });
  }

  /** Items per month for the same filters, newest month first. */
  getTimeline(filter: MediaFilter): Observable<TimelineMonth[]> {
    return this.http.get<TimelineMonth[]>(`${this.baseUrl}/timeline`, {
      params: withFilter(new HttpParams(), filter),
    });
  }

  getFacets(): Observable<MediaFacets> {
    return this.http.get<MediaFacets>(`${this.baseUrl}/facets`);
  }

  /** 404 if it doesn't exist or isn't visible to the caller; 423 if it is sensitive and locked. */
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

  /** Owner of every item only; all-or-nothing. At most 500 items (see `inBatches`), like trash and restore. */
  bulkTags(request: BulkTagsRequest): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.baseUrl}/bulk/tags`, request);
  }

  /**
   * Owner of every item only; all-or-nothing, at most 500. Marking takes a PIN (400 without one), unmarking an
   * unlock (423): see SensitiveService.
   */
  setSensitive(mediaIds: string[], sensitive: boolean): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.baseUrl}/bulk/sensitive`, {
      mediaIds,
      sensitive,
    });
  }

  /** Owner or admin; all-or-nothing. The server removes trashed items for good after a while. */
  trash(mediaIds: string[]): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.baseUrl}/bulk/trash`, { mediaIds });
  }

  /** Owner or admin; all-or-nothing. */
  restore(mediaIds: string[]): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.baseUrl}/bulk/restore`, { mediaIds });
  }
}

/** Library-wide administration, ADMIN only (others get 403). */
@Injectable({ providedIn: 'root' })
export class AdminMediaService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/media`;

  /** Gives the item, with its tags, to another user. */
  setOwner(id: string, ownerId: number): Observable<MediaDetail> {
    return this.http.put<MediaDetail>(`${this.baseUrl}/${id}/owner`, { ownerId });
  }

  /** Photos that look alike, without discarded suggestions; `distance` 0 (near-identical) to 10 (loose). */
  getSimilar(distance: number): Observable<SimilarPhotos> {
    return this.http.get<SimilarPhotos>(`${this.baseUrl}/similar`, { params: { distance } });
  }

  /** Discarded suggestions, latest first. */
  getDismissedSimilar(): Observable<SimilarPhotos> {
    return this.http.get<SimilarPhotos>(`${this.baseUrl}/similar/dismissals`);
  }

  /** Discards a suggestion: these photos (at least two) are never suggested together again. */
  dismissSimilar(mediaIds: string[]): Observable<{ id: number }> {
    return this.http.post<{ id: number }>(`${this.baseUrl}/similar/dismissals`, { mediaIds });
  }

  /** Lets a discarded suggestion come back. 404 if it already did. */
  undismissSimilar(dismissalId: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/similar/dismissals/${dismissalId}`);
  }
}

/** Adds the non-empty filters to a request. */
function withFilter(params: HttpParams, filter: MediaFilter): HttpParams {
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
  if (filter.camera) {
    params = params.set('camera', filter.camera);
  }
  if (filter.hasLocation) {
    params = params.set('hasLocation', true);
  }
  if (filter.sensitive) {
    params = params.set('sensitive', true);
  }
  if (filter.trash) {
    params = params.set('trash', true);
  }
  return params;
}
