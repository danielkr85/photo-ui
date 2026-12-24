import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { Observable, skip, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { PinRequest, UnlockResponse } from '../models/user.model';
import { AuthService } from './auth.service';

/** What the PIN dialog is for, and what to do once it succeeded. */
export interface PinPrompt {
  /** `create`: the user has no PIN yet and chooses one. */
  mode: 'enter' | 'create';
  /** Whether to unlock sensitive items too (marking items only takes having a PIN). */
  unlock: boolean;
  then: () => void;
}

/**
 * The lock on sensitive items. Entering the PIN gets a token that the interceptor sends along for ten minutes; the
 * server leaves sensitive pictures out of its answers without it. The token lives only in memory, so reloading the
 * page, signing out or {@link lock} covers everything again.
 */
@Injectable({ providedIn: 'root' })
export class SensitiveService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly baseUrl = `${environment.apiUrl}/users/me`;

  private readonly grant = signal<UnlockResponse | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly unlocked = computed(() => this.grant() !== null && this.auth.user() !== null);
  /** For the interceptor; null while locked. */
  readonly token = computed(() => (this.unlocked() ? this.grant()!.unlockToken : null));
  /** Emits when sensitive items were unlocked (true) or locked again (false). */
  readonly changes = toObservable(this.unlocked).pipe(skip(1));
  /** Set while the PIN dialog is open. */
  readonly prompt = signal<PinPrompt | null>(null);

  constructor() {
    effect(() => {
      if (!this.auth.user()) {
        untracked(() => {
          this.lock();
          this.prompt.set(null);
        });
      }
    });
    // Timers stop while a phone sleeps: check the time as soon as the page is looked at again.
    document.addEventListener('visibilitychange', () => this.lockIfExpired());
    window.addEventListener('pageshow', () => this.lockIfExpired());
  }

  /** Runs `then` with sensitive items unlocked, asking for the PIN first if needed. */
  whenUnlocked(then: () => void): void {
    if (this.unlocked()) {
      then();
    } else {
      this.prompt.set({ mode: this.pinSet() ? 'enter' : 'create', unlock: true, then });
    }
  }

  /** Runs `then` once the user has a PIN: without one, items marked as sensitive couldn't be opened again. */
  whenPinSet(then: () => void): void {
    if (this.pinSet()) {
      then();
    } else {
      this.prompt.set({ mode: 'create', unlock: false, then });
    }
  }

  /** 400 for a wrong PIN; 429 after five wrong ones. */
  unlock(pin: string): Observable<UnlockResponse> {
    return this.http.post<UnlockResponse>(`${this.baseUrl}/unlock`, { pin }).pipe(
      tap((grant) => {
        clearTimeout(this.timer);
        this.grant.set(grant);
        this.timer = setTimeout(() => this.lock(), Date.parse(grant.expiresAt) - Date.now());
      }),
    );
  }

  /** Changing an existing PIN takes `currentPin` or `password` (400 if wrong). */
  setPin(request: PinRequest): Observable<void> {
    return this.http.put<void>(`${this.baseUrl}/pin`, request).pipe(
      tap(() => {
        const user = this.auth.user();
        if (user) {
          this.auth.updateCurrentUser({ ...user, pinSet: true });
        }
      }),
    );
  }

  lock(): void {
    clearTimeout(this.timer);
    this.grant.set(null);
  }

  private pinSet(): boolean {
    return this.auth.user()?.pinSet ?? false;
  }

  private lockIfExpired(): void {
    const grant = this.grant();
    if (grant && Date.parse(grant.expiresAt) <= Date.now()) {
      this.lock();
    }
  }
}
