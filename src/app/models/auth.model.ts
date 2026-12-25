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
  /** Null for people who only use a personal link. */
  email: string | null;
  displayName: string;
  role: UserRole;
  enabled: boolean;
  /** Whether the user can sign in with a password (false for Google-only users). */
  passwordLogin: boolean;
  googleLinked: boolean;
  /** Until when the user's personal sign-in link works; null without one. */
  linkExpiresAt: string | null;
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

export interface LinkLoginRequest {
  /** The secret at the end of a personal link. */
  token: string;
}

/** Returned by /auth/login, /auth/google, /auth/link and /auth/refresh. */
export interface AccessTokenResponse {
  accessToken: string;
  tokenType: 'Bearer';
  /** ISO instant, e.g. 2026-11-09T19:48:35Z */
  expiresAt: string;
  user: User;
}
