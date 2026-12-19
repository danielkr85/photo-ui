import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Tag, TagGrantsRequest, TagRequest } from '../models/tag.model';

/** Tags for every signed-in user. */
@Injectable({ providedIn: 'root' })
export class TagService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/tags`;

  /** All tags, sorted by name, with the groups each is shared with. */
  getTags(): Observable<Tag[]> {
    return this.http.get<Tag[]>(this.baseUrl);
  }

  /** 409 if the name is taken (case-insensitively). */
  createTag(request: TagRequest): Observable<Tag> {
    return this.http.post<Tag>(this.baseUrl, request);
  }
}

/** Tag administration and sharing, ADMIN only (others get 403). */
@Injectable({ providedIn: 'root' })
export class AdminTagService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/tags`;

  /** 409 on a name clash. */
  renameTag(id: number, request: TagRequest): Observable<Tag> {
    return this.http.put<Tag>(`${this.baseUrl}/${id}`, request);
  }

  /** Replaces the groups the tag shares items with. 404 for an unknown group (nothing changes). */
  setGrants(id: number, request: TagGrantsRequest): Observable<Tag> {
    return this.http.put<Tag>(`${this.baseUrl}/${id}/grants`, request);
  }

  /** Removes the tag from every item, which can make items private again. */
  deleteTag(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }
}
