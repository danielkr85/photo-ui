/** For things inside an album, where it only has to be unique among a few hundred. */
export function newId(): string {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
