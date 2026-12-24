import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { TEST_USER } from '../testing/auth-fixtures';
import { signIn, unlock } from '../testing/sensitive-fixtures';
import { AuthService } from './auth.service';
import { SensitiveService } from './sensitive.service';

const API = environment.apiUrl;

describe('SensitiveService', () => {
  let http: HttpTestingController;
  let service: SensitiveService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(SensitiveService);
    signIn();
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  it('sends the unlock token to the API only, and only while unlocked', () => {
    const client = TestBed.inject(HttpClient);
    const header = (url: string) => {
      client.get(url).subscribe();
      const req = http.expectOne(url);
      req.flush([]);
      return req.request.headers.get('X-Unlock-Token');
    };
    expect(header(`${API}/media`)).toBeNull();
    unlock();
    expect(header(`${API}/media`)).toBe('unlock-1');
    expect(header('https://bucket.example/thumb.webp')).toBeNull();
    service.lock();
    expect(header(`${API}/media`)).toBeNull();
  });

  it('locks by itself when the time is up', () => {
    vi.useFakeTimers();
    unlock();
    vi.advanceTimersByTime(9 * 60_000);
    expect(service.unlocked()).toBe(true);
    vi.advanceTimersByTime(61_000);
    expect(service.unlocked()).toBe(false);
  });

  it('locks at once when looked at again after sleeping past the end', () => {
    unlock();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60_000); // the timer didn't run meanwhile
    document.dispatchEvent(new Event('visibilitychange'));
    vi.restoreAllMocks();
    expect(service.unlocked()).toBe(false);
  });

  it('locks when the user signs out, also for whoever signs in next', () => {
    unlock();
    vi.spyOn(TestBed.inject(AuthService)['router'], 'navigate').mockResolvedValue(true);
    TestBed.inject(AuthService).endSession('password-changed');
    TestBed.tick();
    signIn();
    expect(service.unlocked()).toBe(false);
  });

  it('asks for the PIN only when needed', () => {
    const then = vi.fn();
    service.whenPinSet(then);
    expect(then).toHaveBeenCalledTimes(1);
    service.whenUnlocked(then);
    expect(service.prompt()).toMatchObject({ mode: 'enter', unlock: true });
    unlock();
    service.whenUnlocked(then);
    expect(then).toHaveBeenCalledTimes(2);

    TestBed.inject(AuthService).updateCurrentUser({ ...TEST_USER, pinSet: false });
    service.whenPinSet(then);
    expect(service.prompt()).toMatchObject({ mode: 'create', unlock: false });
  });
});
