import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  ChangePasswordRequest,
  CreateUserRequest,
  SignInLink,
  UpdateUserRequest,
  User,
  UserTheme,
} from '../models/user.model';

/** The signed-in user's own profile. */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/users/me`;

  getCurrentUser(): Observable<User> {
    return this.http.get<User>(this.baseUrl);
  }

  /** Remembers how the user likes the site to look, for all their devices. */
  setTheme(theme: UserTheme): Observable<User> {
    return this.http.put<User>(`${this.baseUrl}/theme`, theme);
  }

  /**
   * 400 "Current password is incorrect" on a wrong current password. On success every session of this user
   * ends, including this one: send them to the login page.
   */
  changePassword(request: ChangePasswordRequest): Observable<void> {
    return this.http.put<void>(`${this.baseUrl}/password`, request);
  }
}

/** User management, ADMIN only (others get 403). There is no public sign-up. */
@Injectable({ providedIn: 'root' })
export class AdminUserService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/users`;

  getUsers(): Observable<User[]> {
    return this.http.get<User[]>(this.baseUrl);
  }

  getUserById(id: number): Observable<User> {
    return this.http.get<User>(`${this.baseUrl}/${id}`);
  }

  /** 409 if the email is taken. */
  createUser(request: CreateUserRequest): Observable<User> {
    return this.http.post<User>(this.baseUrl, request);
  }

  /** An admin can't demote or disable themselves (400). */
  updateUser(id: number, request: UpdateUserRequest): Observable<User> {
    return this.http.put<User>(`${this.baseUrl}/${id}`, request);
  }

  /** For albums-only users (else 400). Replaces an earlier link, and signs out whoever used that. */
  createLink(id: number): Observable<SignInLink> {
    return this.http.post<SignInLink>(`${this.baseUrl}/${id}/link`, null);
  }

  /** Signs out whoever used the link. */
  cancelLink(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}/link`);
  }

  /** 409 while the user still owns media; 400 for yourself. */
  deleteUser(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }
}
