/** A group a tag is shared with (see photo-service TagResponseDto.GroupRef). */
export interface GroupRef {
  id: number;
  name: string;
}

/** A label on media. Items carrying a tag are visible to the members of every group in `sharedWith`. */
export interface Tag {
  id: number;
  name: string;
  /** Sorted by name; empty = the tag shares nothing. */
  sharedWith: GroupRef[];
}

/** Create (any user) or rename (admin). Trimmed server-side; unique case-insensitively (409). */
export interface TagRequest {
  name: string;
}

/** Replaces the groups a tag is shared with; `[]` stops sharing. */
export interface TagGrantsRequest {
  groupIds: number[];
}

export const TAG_NAME_MAX_LENGTH = 100;
