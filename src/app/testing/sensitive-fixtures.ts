import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { environment } from '../../environments/environment';
import { AuthService } from '../services/auth.service';
import { SensitiveService } from '../services/sensitive.service';
import { TEST_USER, tokens } from './auth-fixtures';

/** Signs in a user (one with a PIN, by default). */
export function signIn(pinSet = true): void {
  TestBed.inject(AuthService).login({ email: 'me@example.com', password: 'x' }).subscribe();
  TestBed.inject(HttpTestingController)
    .expectOne(`${environment.apiUrl}/auth/login`)
    .flush(tokens('access', undefined, { ...TEST_USER, pinSet }));
}

/** Unlocks sensitive items of the signed-in user. */
export function unlock(minutes = 10): void {
  TestBed.inject(SensitiveService).unlock('2468').subscribe();
  TestBed.inject(HttpTestingController)
    .expectOne(`${environment.apiUrl}/users/me/unlock`)
    .flush({
      unlockToken: 'unlock-1',
      expiresAt: new Date(Date.now() + minutes * 60_000).toISOString(),
    });
}
