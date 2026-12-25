/** A member as embedded in a group (see photo-service GroupMemberResponseDto). */
export interface GroupMember {
  id: number;
  /** Null for people who only use a personal link. */
  email: string | null;
  displayName: string;
}

/** Admin-managed set of users. Tags granted to a group make the tagged media visible to its members. */
export interface Group {
  id: number;
  name: string;
  description: string | null;
  /** Sorted by display name. */
  members: GroupMember[];
  createdAt: string;
  updatedAt: string;
}

/** Create or rename. `name` ≤ 100 chars, unique case-insensitively; blank `description` is stored as null. */
export interface GroupRequest {
  name: string;
  description: string | null;
}

/** Replaces the whole member list; `[]` removes everyone. */
export interface GroupMembersRequest {
  userIds: number[];
}

export const GROUP_NAME_MAX_LENGTH = 100;
export const GROUP_DESCRIPTION_MAX_LENGTH = 500;
