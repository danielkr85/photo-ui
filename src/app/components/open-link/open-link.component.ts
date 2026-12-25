import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../models/api-error.model';
import { AuthService } from '../../services/auth.service';

/** Where personal links lead (/open/<album>#<secret>): signs the person in and goes on to the album. */
@Component({
  selector: 'app-open-link',
  imports: [RouterLink],
  templateUrl: './open-link.component.html',
  styleUrl: './open-link.component.css',
})
export class OpenLinkComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly error = signal<string | null>(null);
  /** Trying again can help: the server didn't say that the link is over. */
  readonly retry = signal(false);

  constructor() {
    // Another link opened in the same tab changes only the fragment and keeps this component.
    this.route.fragment.pipe(takeUntilDestroyed()).subscribe(() => this.open());
  }

  open(): void {
    this.error.set(null);
    this.retry.set(false);
    // People with a library keep their own account: the link's would show them less.
    if (this.auth.isAuthenticated() && !this.auth.albumsOnly()) {
      this.showAlbum();
      return;
    }
    this.auth.loginWithLink(this.route.snapshot.fragment ?? '').subscribe({
      next: () => this.showAlbum(),
      error: (err) => {
        const over = err instanceof HttpErrorResponse && [400, 401].includes(err.status);
        if (over && this.auth.isAuthenticated()) {
          this.showAlbum(); // still signed in some other way
          return;
        }
        this.retry.set(!over);
        this.error.set(
          over
            ? "This link doesn't work any more. Ask the person who sent it for a new one."
            : apiErrorMessage(err, 'The album could not be opened. Check your connection.'),
        );
      },
    });
  }

  /** Replaces the history entry, so the secret doesn't stay in the address and Back doesn't sign in again. */
  private showAlbum(): void {
    this.router.navigate(['/albums', this.route.snapshot.paramMap.get('albumId')], {
      replaceUrl: true,
    });
  }
}
