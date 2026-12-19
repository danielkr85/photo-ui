import { Group } from '../models/group.model';
import { User } from '../models/user.model';

const STAMP = '2026-11-09T14:32:58';

export function user(id: number, displayName: string, overrides: Partial<User> = {}): User {
  return {
    id,
    email: `${displayName.toLowerCase()}@example.com`,
    displayName,
    role: 'USER',
    enabled: true,
    passwordLogin: false,
    googleLinked: true,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

export function group(
  id: number,
  name: string,
  members: User[] = [],
  overrides: Partial<Group> = {},
): Group {
  return {
    id,
    name,
    description: null,
    members: members.map(({ id, email, displayName }) => ({ id, email, displayName })),
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

export const validationError = (fields: { field: string; message: string }[]) => ({
  timestamp: STAMP,
  status: 400,
  error: 'Bad Request',
  message: 'Validation failed',
  path: '/api/v1/x',
  fields,
});
