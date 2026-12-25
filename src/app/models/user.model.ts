import { UserRole } from './auth.model';

export type { User, UserRole, UserTheme } from './auth.model';

export interface ChangePasswordRequest {
  currentPassword: string;
  /** 12–72 characters. Changing it ends all of the user's sessions. */
  newPassword: string;
}

/** Replacing a PIN takes `currentPin` or, if it was forgotten, the account `password`. */
export interface PinRequest {
  /** 4–12 digits. */
  pin: string;
  currentPin?: string;
  password?: string;
}

export interface UnlockResponse {
  /** Goes into the X-Unlock-Token header. */
  unlockToken: string;
  expiresAt: string;
}

/** Admin only. Leave `password` out for a user who will only sign in with Google. */
export interface CreateUserRequest {
  email: string;
  displayName: string;
  password?: string;
  role: UserRole;
}

/** Admin only. Setting `password` resets it; resetting it or disabling the user signs them out everywhere. */
export interface UpdateUserRequest {
  displayName: string;
  role: UserRole;
  enabled: boolean;
  password?: string;
}

/** A new personal sign-in link. The server shows `token` only this once; see `linkAddress`. */
export interface SignInLink {
  userId: number;
  token: string;
  expiresAt: string;
}

/**
 * The address to send someone: it signs them in and opens the album. The secret comes after the #, which browsers don't
 * send to any server.
 */
export function linkAddress(albumId: string, link: SignInLink): string {
  return `${location.origin}/open/${albumId}#${link.token}`;
}

export const PIN_PATTERN = /^[0-9]{4,12}$/;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;
