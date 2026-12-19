# photo-ui

Angular frontend for the photo album ([photo-service](../photo-service)). The API reference is
`../photo-service/API_DOCUMENTATION.md`; where it and the backend code disagree, the code wins. Rules and structure:
`CLAUDE.md`.

## Running locally

1. Start the backend with a throwaway database (needs podman running):

   ```powershell
   cd ../photo-service
   $env:APP_ADMIN_EMAIL = 'admin@example.com'; $env:APP_ADMIN_PASSWORD = 'local-admin-password'
   ./mvnw.cmd spring-boot:test-run      # http://localhost:8080, allows browser calls from :4200
   ```

2. Install and start the frontend:

   ```bash
   npm ci
   npm start
   ```

3. Open `http://localhost:4200` and sign in. There is no public sign-up: an admin adds people under
   **Manage users** and shares photos with them through **Manage groups**.

The API URL is set in `src/environments/environment*.ts` (`apiUrl`): `http://localhost:8080/api/v1` in development,
`/api/v1` in production, where the UI and API share one origin behind the edge proxy.

### Google sign-in (optional)

Set `googleClientId` in `src/environments/environment*.ts` to the OAuth Web client ID also given to the backend as
`APP_GOOGLE_CLIENT_ID` (a client whose authorized origins include the photos site and `http://localhost:4200`). The
button only appears when it's set. Setup: `../photo-service/docs/google-sign-in.md`.

## Checks

```bash
npm run format            # or format:check
npx ng build              # production build, no warnings allowed
npx ng test --watch=false # unit tests (Vitest)
```

## Container image

`Dockerfile` builds the production bundle and serves it with Caddy on :80 (TLS and `/api` routing are done by the
edge proxy). It is normally built and run by `../photo-database/compose.yaml`.
