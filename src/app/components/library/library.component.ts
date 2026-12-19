import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

/** Home page. The photo grid, filters and uploads arrive with the media library (phase 2). */
@Component({
  selector: 'app-library',
  imports: [RouterLink],
  template: `
    <h2 class="h3 mb-3">Library</h2>
    <div class="card bg-body-tertiary border-0">
      <div class="card-body p-4 text-center">
        <i class="bi bi-images display-5 text-body-secondary" aria-hidden="true"></i>
        <p class="mt-3 mb-1">No photos or videos yet.</p>
        <p class="text-muted small mb-0">
          Uploading and browsing are coming next.
          @if (auth.isAdmin()) {
            Meanwhile you can set up <a routerLink="/admin/users">users</a> and
            <a routerLink="/admin/groups">groups</a>.
          }
        </p>
      </div>
    </div>
  `,
})
export class LibraryComponent {
  protected readonly auth = inject(AuthService);
}
