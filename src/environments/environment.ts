export const environment = {
  /** Same origin in production: the reverse proxy routes /api/* to the backend and everything else to the UI. */
  apiUrl: '/api/v1',
  /**
   * OAuth Web client ID (same value as the backend's APP_GOOGLE_CLIENT_ID). Empty hides "Sign in with Google".
   * The album has its own client, separate from the finances app (see ../photo-service/docs/google-sign-in.md).
   */
  googleClientId: '396587675978-6mojh0r19r311e8unife79ep3r160ra2.apps.googleusercontent.com',
};
