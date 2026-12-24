import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { SensitiveService } from '../../services/sensitive.service';
import { signIn } from '../../testing/sensitive-fixtures';
import { PinDialogComponent } from './pin-dialog.component';

const ME = `${environment.apiUrl}/users/me`;

describe('PinDialogComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PinDialogComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function open() {
    const fixture = TestBed.createComponent(PinDialogComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance };
  }

  it('unlocks with the PIN, keeping the dialog open after a wrong one', async () => {
    signIn();
    const sensitive = TestBed.inject(SensitiveService);
    const then = vi.fn();
    sensitive.whenUnlocked(then);
    const { fixture, component } = open();

    component.form.patchValue({ pin: '1111' });
    component.submit();
    http
      .expectOne(`${ME}/unlock`)
      .flush(
        { status: 400, message: 'PIN is incorrect' },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('PIN is incorrect');
    expect(then).not.toHaveBeenCalled();

    component.form.patchValue({ pin: '2468' });
    component.submit();
    const req = http.expectOne(`${ME}/unlock`);
    expect(req.request.body).toEqual({ pin: '2468' });
    req.flush({ unlockToken: 't', expiresAt: new Date(Date.now() + 600_000).toISOString() });
    expect(sensitive.unlocked()).toBe(true);
    expect(sensitive.prompt()).toBeNull();
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('lets a user without a PIN choose one, without unlocking when that is all it takes', () => {
    signIn(false);
    const sensitive = TestBed.inject(SensitiveService);
    const then = vi.fn();
    sensitive.whenPinSet(then);
    const { component } = open();

    component.form.setValue({ pin: '12', confirmPin: '12' });
    component.submit(); // too short: no request
    component.form.setValue({ pin: '2468', confirmPin: '2469' });
    component.submit(); // not the same: no request
    component.form.setValue({ pin: '2468', confirmPin: '2468' });
    component.submit();
    const req = http.expectOne(`${ME}/pin`);
    expect(req.request.body).toEqual({ pin: '2468' });
    req.flush(null);
    expect(then).toHaveBeenCalledTimes(1);
    expect(sensitive.unlocked()).toBe(false);
    expect(TestBed.inject(AuthService).user()?.pinSet).toBe(true);
  });
});
