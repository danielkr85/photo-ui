import { Component, computed, inject } from '@angular/core';
import { ALBUM_DESCRIPTION_MAX_LENGTH } from '../../models/album.model';
import {
  DEFAULT_TRANSITION,
  EFFECTS,
  PATTERNS,
  themedFirst,
  THEMES,
  TRANSITIONS,
} from '../../shared/album-themes';
import { PALETTES } from '../../services/theme.service';
import { ColorPickerComponent } from '../color-picker/color-picker.component';
import { AlbumEditorStore } from './album-editor.store';

/** The shown page's background and place, and the album's theme and description. */
@Component({
  selector: 'app-album-page-panel',
  imports: [ColorPickerComponent],
  template: `
    @if (store.page(); as page) {
      <h3 class="h6">Page {{ store.pageIndex() + 1 }}</h3>
      <app-color-picker
        class="d-block mb-2"
        label="Background colour"
        [color]="page.background.color"
        [colors]="store.theme().colors"
        (picked)="store.setBackground({ color: $event })"
      />
      <label class="form-label small mb-1" for="pattern">Pattern</label>
      <select
        id="pattern"
        class="form-select form-select-sm mb-2"
        (change)="store.setBackground({ pattern: $any($event.target).value || null })"
      >
        <option value="" [selected]="!page.background.pattern">None</option>
        @for (pattern of patterns(); track pattern.id) {
          <option [value]="pattern.id" [selected]="pattern.id === page.background.pattern">
            {{ pattern.label }}
          </option>
        }
      </select>
      <label class="form-label small mb-1" for="animation">Animation</label>
      <select
        id="animation"
        class="form-select form-select-sm mb-2"
        (change)="store.setBackground({ animation: $any($event.target).value || null })"
      >
        <option value="" [selected]="!page.background.animation">None</option>
        @for (effect of effects(); track effect.id) {
          <option [value]="effect.id" [selected]="effect.id === page.background.animation">
            {{ effect.label }}
          </option>
        }
      </select>
      <div class="d-flex flex-wrap gap-2 mb-4">
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          (click)="store.setBackground(page.background, true)"
        >
          Use on all pages
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          (click)="store.duplicatePage()"
        >
          Duplicate
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          [disabled]="store.pageIndex() === 0"
          (click)="store.movePage(-1)"
        >
          Move forward
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          [disabled]="store.pageIndex() === store.pages().length - 1"
          (click)="store.movePage(1)"
        >
          Move back
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline-danger"
          [disabled]="store.pages().length === 1"
          (click)="store.removePage()"
        >
          Delete page
        </button>
      </div>
    }

    @if (store.page(); as page) {
      <h3 class="h6">Page transition</h3>
      @if (store.pageIndex() > 0) {
        <label class="form-label small mb-1" for="transition">
          Turning from page {{ store.pageIndex() }} to {{ store.pageIndex() + 1 }}
        </label>
        <select
          id="transition"
          class="form-select form-select-sm mb-2"
          (change)="store.setTransition($any($event.target).value)"
        >
          @for (t of transitions; track t.id) {
            <option [value]="t.id" [selected]="t.id === (page.transition ?? defaultTransition)">
              {{ t.label }}
            </option>
          }
        </select>
        <div class="d-flex flex-wrap gap-2 mb-4">
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            (click)="store.previewTransition()"
          >
            <i class="bi bi-play-fill me-1" aria-hidden="true"></i>Show it
          </button>
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            (click)="store.setTransition(page.transition ?? defaultTransition, true)"
          >
            Use for all pages
          </button>
        </div>
      } @else {
        <p class="small text-body-secondary mb-4">
          Choose how each page appears on page 2 and after. The album opens with page 1.
        </p>
      }
    }

    <h3 class="h6">Album</h3>
    <label class="form-label small mb-1" for="theme">Theme</label>
    <select
      id="theme"
      class="form-select form-select-sm"
      aria-describedby="themeHint"
      (change)="setTheme($any($event.target).value)"
    >
      @for (theme of themes; track theme.id) {
        <option [value]="theme.id" [selected]="theme.id === store.theme().id">
          {{ theme.label }}
        </option>
      }
    </select>
    <p class="form-text mt-1 mb-2" id="themeHint">
      Decides what is offered first and how new things look. What's on the pages stays as it is.
    </p>
    <div class="row g-2">
      <div class="col-6">
        <label class="form-label small mb-1" for="sitePalette">Site colours</label>
        <select
          id="sitePalette"
          class="form-select form-select-sm"
          aria-describedby="siteThemeHint"
          (change)="store.setSiteTheme({ palette: $any($event.target).value || null })"
        >
          <option value="" [selected]="!store.siteTheme()?.palette">Viewer's own</option>
          @for (palette of palettes; track palette.value) {
            <option
              [value]="palette.value"
              [selected]="palette.value === store.siteTheme()?.palette"
            >
              {{ palette.label }}
            </option>
          }
        </select>
      </div>
      <div class="col-6">
        <label class="form-label small mb-1" for="siteBrightness">Site brightness</label>
        <select
          id="siteBrightness"
          class="form-select form-select-sm"
          aria-describedby="siteThemeHint"
          (change)="store.setSiteTheme({ brightness: $any($event.target).value || null })"
        >
          <option value="" [selected]="!store.siteTheme()?.brightness">Viewer's own</option>
          <option value="light" [selected]="store.siteTheme()?.brightness === 'light'">
            Light
          </option>
          <option value="dark" [selected]="store.siteTheme()?.brightness === 'dark'">Dark</option>
        </select>
      </div>
    </div>
    <p class="form-text mt-1 mb-2" id="siteThemeHint">
      How the whole site looks to everyone while this album is open. They can still switch to their
      own look.
    </p>
    <label class="form-label small mb-1" for="description">Description</label>
    <textarea
      id="description"
      class="form-control form-control-sm"
      rows="3"
      [maxLength]="descriptionMax"
      [value]="store.content()?.description ?? ''"
      (input)="setDescription($any($event.target).value)"
    ></textarea>
  `,
})
export class AlbumPagePanelComponent {
  readonly store = inject(AlbumEditorStore);
  readonly themes = THEMES;
  readonly palettes = PALETTES;
  readonly transitions = TRANSITIONS;
  readonly defaultTransition = DEFAULT_TRANSITION;
  readonly descriptionMax = ALBUM_DESCRIPTION_MAX_LENGTH;
  readonly patterns = computed(() => themedFirst(PATTERNS, this.store.theme().patterns));
  readonly effects = computed(() => themedFirst(EFFECTS, this.store.theme().effects));

  setTheme(theme: string): void {
    this.store.change((c) => ({ ...c, theme }));
  }

  setDescription(description: string): void {
    this.store.change((c) => ({ ...c, description: description || null }), 'description');
  }
}
