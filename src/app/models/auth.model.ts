/**
 * ALBUM_VIEWER: only albums shared with them, and no PIN; USER: the library, and makes and shares albums; ADMIN:
 * everything.
 */
export type UserRole = 'ALBUM_VIEWER' | 'USER' | 'ADMIN';

/** How a user likes the site to look (see ThemeService for the values). */
export interface UserTheme {
  palette: string;
  brightness: string;
}

export interface User {
  id: number;
  email: string;
  displayName: string;
  role: UserRole;
  enabled: boolean;
  /** Whether the user can sign in with a password (false for Google-only users). */
  passwordLogin: boolean;
  googleLinked: boolean;
  /** Whether the user has chosen a PIN for sensitive items. */
  pinSet: boolean;
  /** Null until they choose one. */
  theme: UserTheme | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface GoogleLoginRequest {
  /** The credential returned by Google Identity Services. */
  idToken: string;
}

/** Returned by /auth/login, /auth/google and /auth/refresh. */
export interface AccessTokenResponse {
  accessToken: string;
  tokenType: 'Bearer';
  /** ISO instant, e.g. 2026-11-09T19:48:35Z */
  expiresAt: string;
  user: User;
}
