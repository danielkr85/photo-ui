const TAG_COLORS = 6;

/** A colour class (themes.css) chosen by id, so a tag looks the same everywhere and after a rename. */
export function tagColorClass(tagId: number): string {
  return `tag-color-${tagId % TAG_COLORS}`;
}
