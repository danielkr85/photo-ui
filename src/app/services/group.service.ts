import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Group, GroupMembersRequest, GroupRequest } from '../models/group.model';

/** Group management, ADMIN only (others get 403). */
@Injectable({ providedIn: 'root' })
export class AdminGroupService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/groups`;

  /** Sorted by name. */
  getGroups(): Observable<Group[]> {
    return this.http.get<Group[]>(this.baseUrl);
  }

  /** 409 if another group already has the name (case-insensitively). */
  createGroup(request: GroupRequest): Observable<Group> {
    return this.http.post<Group>(this.baseUrl, request);
  }

  /** 404 if the group is gone; 409 on a name clash. */
  updateGroup(id: number, request: GroupRequest): Observable<Group> {
    return this.http.put<Group>(`${this.baseUrl}/${id}`, request);
  }

  /** Replaces the member list. 404 if the group or any user doesn't exist (nothing changes then). */
  setMembers(id: number, request: GroupMembersRequest): Observable<Group> {
    return this.http.put<Group>(`${this.baseUrl}/${id}/members`, request);
  }

  /** Removes the group and its memberships; the users stay. */
  deleteGroup(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }
}
