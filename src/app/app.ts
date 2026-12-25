import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { PinDialogComponent } from './components/pin-dialog/pin-dialog.component';
import { AuthService } from './services/auth.service';
import { SensitiveService } from './services/sensitive.service';
import { PALETTES, ThemePreference, ThemeService } from './services/theme.service';
import { UploadQueueService } from './services/upload-queue.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PinDialogComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly sensitive = inject(SensitiveService);
  protected readonly menuOpen = signal(false);
  protected readonly themes = inject(ThemeService);
  protected readonly uploads = inject(UploadQueueService);
  protected readonly paletteOptions = PALETTES;
  protected readonly themeOptions: { value: ThemePreference; label: string; icon: string }[] = [
    { value: 'light', label: 'Light', icon: 'bi-sun' },
    { value: 'dark', label: 'Dark', icon: 'bi-moon-stars' },
    { value: 'auto', label: 'Auto', icon: 'bi-circle-half' },
  ];
}
