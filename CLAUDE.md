# Project Rules — Photo UI

Angular frontend for **photo-service** (`../photo-service`): the photo and video library, sharing through groups
and tags, uploads and admin tools. Siblings: `../photo-database` (PostgreSQL + full-stack compose) and the build
plan. Built from `../../finances-ui` (auth service, interceptor, guards, login, profile, admin users, theme).
**Brand-new app with no outside users:** never add backward-compatibility code. Rename and remove things directly.

**The backend is the source of truth.** The API reference is `../photo-service/API_DOCUMENTATION.md`; when it and
the backend code disagree, the code wins. Before adding or changing a model field, read the matching DTO in
`../photo-service/src/main/java/com/narvalo/photoservice/dto/`. Never invent endpoints or fields.

## Identity
- **Tech**: Angular 21 (standalone, **zoneless**, signals) · TypeScript 5.9 strict + strict templates · RxJS 7.8 ·
  Bootstrap 5.3 + Bootstrap Icons · Vitest (via `@angular/build:unit-test`) · Prettier
- **API**: `environment.apiUrl` — `/api/v1` in production (same origin: the shared edge Caddy routes `/api/*` to the
  backend), `http://localhost:8080/api/v1` in development (backend CORS allows `:4200`).
- **Google sign-in**: `environment.googleClientId` is the album's own OAuth client and must equal the
  backend's `APP_GOOGLE_CLIENT_ID` (empty hides the button); see `../photo-service/docs/google-sign-in.md`.
- **Deployment**: `Dockerfile` builds the bundle and serves it with Caddy on :80 (`docker/Caddyfile`: SPA fallback,
  `no-cache` on `index.html`, immutable hashed bundles). The edge proxy (`edge/sites/photos.caddy`) sets a strict
  CSP (`script-src 'self'`): **no inline scripts or event handlers** in `index.html`. Media will load from the S3
  bucket origin, which the CSP must allow in `img-src`/`media-src`/`connect-src`.

## Commands
| Command | Use |
|---|---|
| `npm start` | Dev server on :4200 (needs the backend on :8080: `../photo-service`, `./mvnw.cmd spring-boot:test-run`) |
| `npx ng build` | Production build — must pass with no errors or warnings |
| `npx ng test --watch=false` | All unit tests, once |
| `npm run format` / `npm run format:check` | Prettier over `src/` (write / verify) |

After adding or removing a dependency, check `podman build .` still passes: npm on Windows can drop Linux-only
optional peers (`@emnapi/*`) from the lockfile and the image's `npm ci` then fails. Fix it by regenerating the lock
in Linux: `podman run --rm -v "<repo>:/app" -w /app docker.io/library/node:24-alpine npm install --package-lock-only`.

After any change, run `npm run format`, then the build and the tests. All three must be clean before you call the
work done.

## Structure
```
src/app/
├── components/<name>/   one folder per component: .ts + .html (+ .css only if it has styles, + .spec.ts)
│                        library (home: grid, filters, bulk tags), media-viewer (overlay used by library),
│                        timeline-scrubber (the library's month rail),
│                        upload, login, profile, admin-users, admin-groups, admin-tags,
│                        admin-scans (list + start form), admin-scan (one scan's report, imports and the file being read),
│                        trash, admin-jobs (queue stats, failed/waiting/running/done, attempt details),
│                        admin-usage (cloud usage, cost estimates, editable prices), admin-similar (near-duplicates),
│                        related-media (same day, tag or nearby days, for a group in admin-similar),
│                        albums (list + start), album-page (draws a page: view, edit, thumb), album-book (turns
│                        between pages with their transitions), album-viewer, sound-button (its speaker), video-badge,
│                        album-effect (moving backgrounds),
│                        album-editor (canvas, its panels, and AlbumEditorStore), color-picker,
│                        open-link (where personal links lead)
├── services/            all HTTP calls; one service per backend resource (AdminUserService in user.service.ts,
│                        AdminGroupService in group.service.ts, TagService + AdminTagService in tag.service.ts,
│                        MediaService + AdminMediaService in media.service.ts, AlbumService, UploadService, AdminJobService in
│                        job.service.ts, AdminScanService in scan.service.ts, AdminUsageService in usage.service.ts), plus ThemeService,
│                        UploadQueueService (root-scoped upload queue: hash → start → parts to S3 → complete;
│                        also uploads browser-scan items via the scan; cleared on sign-out) and
│                        SensitiveService (the PIN lock: unlock token, prompt, auto-lock) and
│                        BrowserScanService (sends the JSON files of a Google Takeout, then hashes a picked folder for a BROWSER scan, keeps its files for
│                        importing in this tab; cleared on sign-out)
├── models/              TS types mirroring backend DTOs, plus small pure helpers (apiErrorMessage)
├── interceptors/        auth.interceptor.ts (bearer token, refresh-and-retry, credentials on /auth)
├── guards/              authGuard, adminGuard, guestGuard, libraryGuard (albums-only accounts → /albums)
├── shared/              dates.ts, form-errors.ts, format.ts (sizes, local dates), hero-transition.ts (photos growing
│                        out of the page into a viewer and back),
│                        batches.ts (bulk calls 500 ids at a time), hash.ts (chunked SHA-256 with hash-wasm),
│                        album-themes.ts (themes, frames, patterns, fonts), album-tunes.ts (carols as notes),
│                        album-geometry.ts (move, size, turn, restack, crop), pointers.ts (drag, pinch, wheel),
│                        zoom-pan.directive.ts (zooming into a photo or page)
└── testing/             fixtures for specs (auth-fixtures.ts, api-fixtures.ts)
```
Routes (`app.routes.ts`) are lazy `loadComponent`s. Everything except `/login` and `/open/:albumId` sits under the `authGuard` parent;
admin pages (`/admin/users`, `/admin/groups`, `/admin/tags`, `/admin/scans`, `/admin/scans/:id`, `/admin/jobs`,
`/admin/similar`, `/admin/usage`) also need `adminGuard`. `/upload` is the upload page, `/trash` the trash; `/albums`,
`/albums/:id` and `/albums/:id/edit` the albums.
Library filters live in the URL query (`q`, `type`, `from`, `to`, `tags`, `tagMode`, `owner`, `untagged`, `camera`,
`hasLocation`); the library reloads when they change. It loads **days** (`/media/days`, 10 days per request as
the user scrolls), each showing a stable sample of 8 items and a "+N" tile that loads the whole day
(`/media?from=day&to=day`, 100 per page) and "Show fewer" to go back. Items still processing are refreshed with one
`/media/summaries` call every 4 s. Day sections use `content-visibility: auto`. "Jump to" loads `/media/timeline`
when opened and restarts the list from the chosen month's day cursor (not in the URL); the same timeline feeds the
`timeline-scrubber` rail on the right (loaded with every new list; a click or the arrow keys pick a month). Dragging on
it (touch: hold still first; keyboard: Shift) marks a period, which sets `from` and `to`; the rail then still shows all
of time (`allMonths`, a second `/media/timeline` request without the dates) with the period as a band.
Selecting starts with "Select", or from any item: a long press (`shared/long-press.directive.ts`), its check circle on
hover, or Ctrl/Cmd+click (`quickSelect`, which keeps the item where it is on screen when the bulk bar appears).
"Select all" (next to the match count while filtering, and in the bulk bar) loads `/media/ids` (the user's own matches,
on screen or not); bulk tag, trash and restore calls go through `inBatches` (500 ids per request, the server's limit).
**Sensitive items** (marked by the owner in the bulk bar or viewer) come from the server `locked`, without picture or
title, until `SensitiveService` has an unlock token (10 minutes, in memory, sent by the interceptor as `X-Unlock-Token`).
Anything that needs the PIN goes through `whenUnlocked()` / `whenPinSet()`, which open `pin-dialog` (rendered by the app
shell, deferred). When the lock comes back on, pages must cover what they loaded unlocked at once: the library derives
`days` through `covered()`, the viewer its `state`; trash and similar photos load again (`SensitiveService.changes`).
Video cells play their `clipUrl` while a mouse rests on them. The viewer shows the grid's thumbnail at once and fades
the preview in over it; opening and closing animate with view transitions (`media-hero`, set on one element at a
time). It pushes a history entry so Back closes it, and has a full screen mode (F, the button or a tap on the photo;
the browser's own full screen where available, the page's otherwise).
"Full quality" (Z or the button) shows the original one image pixel per screen pixel, to drag or scroll around; it stays
on, at the same spot, while stepping to other items. HEIC and RAW, which browsers can't show, zoom the preview.
**Similar photos** opens the viewer on a group with `zoomWidth` (all copies the same size on screen, so stepping compares
quality) and `allowTrash` (never the last copy). Discarding a suggestion is stored on the server; what was deleted or
discarded on the page stays there, reduced, with Undo until the list loads again.

**Albums**: a page is 1200 × 900 units; `album-page` scales it with CSS alone (`--u` = a 1200th of the container's
width), so every size on it is `calc(var(--u) * n)`. The viewer uses only what `GET /albums/{id}` returned: people an
album is shared with get 404 from `/media/{id}`. In the editor every change goes through `AlbumEditorStore.change()`
(undo and autosave; one save at a time, with the `version` of the last). To add a theme: an entry in
`shared/album-themes.ts`, its SVGs in `public/album/stickers/<id>/`, and CSS for new frames in
`album-page.component.css`. Animated backgrounds (`album-effect`) are pieces from `shared/album-effects.ts` moved by CSS
(transforms and opacity only), frozen in thumbnails and with reduced motion. Videos on a page play their silent clip by themselves
(only when pointed at with reduced motion); one with a `trim` plays that part of the real video instead. `appVideoPart` keeps any
player within a part (the file is always the whole video), `album-video-trim` picks it. `album-page-strip` reorders pages by
dragging (a finger holds first). Page transitions are CSS in `album-book.component.css` (an out and an in half each; back plays
them reversed). Built-in tunes are notes played with Web Audio (`AlbumMusicService`). Music starts when an album opens; where
the browser holds it back (`waiting`), with the first click or key. Page colours are the album maker's, so they don't follow the palette.
A photo's `crop` (`{ x, y, zoom }`, null: centred) is drawn with percentages only (`cropStyle`), so it holds for any frame
size; `recrop` in `album-geometry.ts` does the moving. A double click, Enter or the inspector's button goes inside the
frame (`store.cropping`). The photo picker has the library's `timeline-scrubber` (class `inline`); a click there lists from
that month back by setting `to`, because `/media` and `/media/timeline` cursors differ. The magnifier on a photo there opens `album-media-preview`: large, with
steps through the list and "Add to page"; it shares `shared/lightbox.css` with the album viewer.
An opened photo steps through its own page only, so nobody skips pages by accident. Pointing at a photo never changes what lies in
front (it would cover what is on it), and one that fills the page (`isBackdrop`) does not light up.
`appZoomPan` zooms the page in full screen and every opened photo (wheel, pinch, double tap, Z, + and −). It writes the
transform itself, without change detection. Viewers get no originals, so photos are enlarged from the preview.

## Core Non-Negotiables

### Angular style
- **Zoneless**: all component state lives in `signal` / `computed` / `toSignal`. Never assign plain fields inside a
  `subscribe` and never call `ChangeDetectorRef.detectChanges()`: without zone.js the view won't update.
- **`inject()`**, not constructor injection. Inputs use `input()` / `input.required()`.
- Standalone components only (no NgModules; don't write `standalone: true`, it's the default). Use built-in control
  flow (`@if`, `@for` with `track`, `@switch`), never `*ngIf`/`*ngFor`.
- Typed reactive forms via `FormBuilder` (`nonNullable` where it fits). Cross-field rules are plain validator
  functions on the group. Use `getRawValue()` when disabled controls must still be sent (e.g. a user's locked
  email).
- Read form values in templates through signals (`toSignal(control.valueChanges, { initialValue })`), not by
  calling `form.get(...).value` in conditionals.
- For a `<select>` whose options load asynchronously, bind `[selected]` on each `<option>`, not `[value]` on the
  `<select>` (that runs before the options exist).

### HTTP and auth
- **Components never use `HttpClient`.** Services do, and they return Observables typed with the models.
- Never set `Authorization` or `withCredentials` by hand: `authInterceptor` does both.
- The access token lives **only in memory** (`AuthService`). Never put tokens in localStorage or sessionStorage.
- Only `AuthService.refresh()` may call `/auth/refresh`. It shares one in-flight request and takes a Web Lock across
  tabs, because a refresh token works once and reuse signs out every session from that login.
- When the server has already ended the session (password change), call `AuthService.endSession(reason)`; the
  login page shows why.
- Don't add caching that could outlive a user switch (a different user must never see the previous one's data).
- **Uploads go straight to S3**: `UploadService.putPart` PUTs each chunk to its presigned URL with `HttpClient`
  (outside `environment.apiUrl`, so no token) and reads the `ETag` response header, which the bucket's CORS must
  expose. Files are hashed in the browser first so duplicates are skipped without sending bytes. A part
  with no progress for `PART_STALL_MS` (60 s) is aborted and sent again: connections can go quiet without failing.
- Effects that write a signal they also read loop forever (it froze the test run once): read inside
  `untracked()`. `toObservable()` needs the injection context: call it in the constructor, not `ngOnInit`.
- **Media URLs are presigned S3 URLs** returned by the API. They go straight into `<img>`/`<video>` or `fetch` and
  must **never** get the `Authorization` header (the interceptor only touches `environment.apiUrl`; keep it so and
  keep the spec proving it).

### Sharing model (mirror the backend; the server enforces it anyway)
- A user sees: their own items, everything if ADMIN, and items carrying a tag granted to one of their groups.
- Roles: ALBUM_VIEWER (only albums, no PIN: `auth.albumsOnly()`), USER (library, PIN, makes and shares albums), ADMIN.
- **Personal links** (`album-links` in the editor's share panel, admins only): `/open/<album>#<secret>` signs an albums-only
  person in and goes on to the album. The secret stays after the `#` (never sent with a request for the page) and leaves the
  history. People with a library keep their own account when they open one. Link-only people have no `email`.
- In an album, items of others than its owner are hidden from people who only have the album until an admin opens them
  there (share panel; `AlbumItem.opened` and `ownerName`).
- Only an item's owner edits its tags and metadata. Hide or disable those controls for everyone else.
- The owner and admins delete (`canTrash`). Deleting moves to the trash: it asks for confirmation in place (no
  `confirm()` dialogs) and still offers Undo.
- Admins manage users, groups (members replaced as a whole), and tag → group grants.

### Errors and UX
- The server's error `message` is written to be shown to users. Use `apiErrorMessage(err, fallback)` for alerts;
  for forms, use `applyServerErrors(form, err, fallback, aliases?)`, which puts `fields[]` messages under the matching
  controls, and show them with `serverError(control) ?? '<client message>'` in `.invalid-feedback`.
- Turn known conflicts into specific guidance (e.g. a 409 on deleting a user means "still owns media, disable
  instead"; a 409 on a group name means "name taken").
- Every list has loading, error and empty states. Saving buttons show a spinner and disable while in flight.
- Accessibility: every input has a `<label for>`, icon-only buttons have `aria-label`, and status is never shown by
  colour alone.

### Styling
- Bootstrap utility classes first; component `.css` only for what Bootstrap can't do. Use Bootstrap variables
  (`var(--bs-…)`, `bg-body-tertiary`), not hard-coded colours.
- Bootstrap CSS and JS are loaded from `angular.json` (`styles`/`scripts`); `src/styles.css` (icons, font, shapes) and `src/themes.css` (colours) load after it.
  Modals and dropdowns use `data-bs-toggle`; the navbar collapse is signal-driven so it closes on navigation.
- Keep the layout usable at phone width.
- **Motion and controls feel the same everywhere**: use `--app-ease` (hover, appearing), `--app-ease-in-out` (whole pages) and
  `heroTransition` for photos that open; always honour `prefers-reduced-motion`. Controls and notes on top of photos are
  `glass` / `glass-button` (`src/styles.css`), never Bootstrap buttons.
- **Whose look**: `ThemeService` saves palette and brightness with the account (`PUT /users/me/theme`); localStorage only
  bridges the time before sign-in, with the user id beside it so the next person doesn't inherit it. An album's `siteTheme`
  is worn (`wear`) while the album or its editor is open, until the user picks something in the menu; it never changes
  their own choice.
- **Palettes and brightness** (`ThemeService` sets `data-palette` and `data-bs-theme` on `<html>`;
  `public/theme-init.js`, loaded by `index.html`, applies both before boot). Palettes are Sunset (default), Ocean and
  Meadow, defined in `src/themes.css`; shapes, font (self-hosted Nunito) and shared looks are in `src/styles.css`. To
  add a palette: a light and a dark block plus a swatch in `themes.css`, then `Palette` and `PALETTES` in
  `theme.service.ts` and `theme-init.js`. Everything must work in every palette, light and dark, with WCAG AA text contrast. Never use classes with fixed
  light colours (`text-bg-light`, `btn-light`, `bg-light`, `bg-white`, `text-dark`); use `bg-body-tertiary text-body`,
  `btn-outline-secondary` and the other `--bs-body-*` tokens. Theme-dependent component CSS goes under
  `:host-context([data-bs-theme='dark'])`, not `prefers-color-scheme`. Check visual changes in all palettes, light and dark.

## Coding Conventions
- Prettier (`.prettierrc`): 100-char lines, single quotes, 2-space indent, LF line endings (`.gitattributes`,
  `.editorconfig`). `src/` is fully formatted; keep it that way with `npm run format`.
- File names `kebab-case.component.ts`; classes `PascalCase` with a `Component`/`Service`/`Pipe` suffix; constants
  `UPPER_SNAKE_CASE`.
- User-facing text is sentence case and plain ("Add group", "Can't be before the start date").
- Comment *why* (a rule from the backend, a pitfall), not *what*. Doc comments on service methods state the required
  role and notable error statuses.

## Testing
- Vitest with globals (`describe`, `it`, `expect`, `vi`). Specs sit next to the code (`*.spec.ts`).
- HTTP: `provideHttpClient()` + `provideHttpClientTesting()`, `HttpTestingController.expectOne(...)` and `verify()` in
  `afterEach`. Add `withInterceptors([authInterceptor])` only when testing the interceptor.
- Routing: `provideRouter([])`, plus a stub `ActivatedRoute`
  (`{ snapshot: { paramMap: convertToParamMap({...}), queryParamMap: ... } }`), and
  `vi.spyOn(router, 'navigate').mockResolvedValue(true)`.
- Build data with `testing/api-fixtures.ts` (`user()`, `group()`, `validationError()`) and
  `testing/auth-fixtures.ts` (`tokens()`, `TEST_USER`). Code behind the refresh lock resolves asynchronously, so
  `await flushMicrotasks()` before expecting the request.
- **Assert exact request bodies** for anything that saves. The backend rejects extra or missing fields, so payload
  shape is the most valuable thing to test.

### Checking against the real backend (optional, for contract changes)
Unit tests only prove the payloads match what we *think* the server wants. To check against real code, run a
**throwaway** backend: `cd ../photo-service` and `./mvnw.cmd spring-boot:test-run` (Testcontainers PostgreSQL, profile
`local`; set `APP_ADMIN_EMAIL`/`APP_ADMIN_PASSWORD`, and `APP_CORS_ALLOWED_ORIGINS` for your dev-server origin). Add
`-Dspring-boot.run.arguments=--server.port=8081` if :8080 is taken. Replay payloads with a Node script (`fetch`), then
stop it.

### Checking in a browser (for visual changes)
Run a second dev server (`npx ng serve --port 4201`) and the throwaway backend from above, with
`APP_CORS_ALLOWED_ORIGINS=http://localhost:4201`. Seed it over the API, then drive headless Edge
(`msedge --headless=new --remote-debugging-port=9333`) from a Node script over the DevTools protocol.
- If the throwaway backend is not on :8080, rewrite `http://localhost:8080` inside that browser only, with
  `Page.addScriptToEvaluateOnNewDocument` wrapping `XMLHttpRequest.prototype.open`.
- Headless Edge reports a dark colour scheme, so "Auto" renders dark: set `localStorage['photos-theme']` to
  `light` and reload to check the light theme.
- Sign in through the login form, then take screenshots at 1280px and 390px wide.
- Record console errors and failed requests too.

Stop every process you started (by PID) afterwards. Never touch a server you didn't start on :4200 or :8080.

## Environment
- Windows 11; Git Bash and PowerShell are both available. **Python and jq are not installed**: use Node, sed or
  PowerShell for scripting.
- `git config core.autocrlf` is `true` locally; `.gitattributes` forces LF, so ignore any leftover CRLF warnings.

## Known Gaps
- Videos play from `playbackUrl` in a plain `<video>`
  (the original, or the server's H.264 copy). Browser scans pick folders with `<input webkitdirectory>`; in
  headless Edge, `DOM.setFileInputFiles` needs the folder path, not the files. The grid uses square cells
  (no justified layout yet) and the viewer is an overlay without its own URL.
- Checked in headless Edge against a throwaway backend with MinIO (light and dark, 1280px and 390px): login,
  upload (including duplicates), library, viewer with tagging, bulk tagging, tag sharing, admin users/groups,
  server and browser scans with import, video playback (HEVC via the H.264 copy), albums (building one with real mouse
  and touch input, sharing, viewing as an albums-only account, under the live CSP).
  Uploading in the browser uses `DOM.setFileInputFiles` over the DevTools protocol. Profile is covered by its
  inherited behaviour only.
