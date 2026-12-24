import { concatMap, from, map, Observable } from 'rxjs';

/** The most items the server takes in one bulk call. */
export const BULK_LIMIT = 500;

/**
 * Sends any number of ids to a bulk call, `BULK_LIMIT` at a time and one request after another. Emits how many ids
 * are done after each request. Each request is all-or-nothing, but if one fails the earlier ones stay done.
 */
export function inBatches(
  ids: readonly string[],
  send: (batch: string[]) => Observable<unknown>,
): Observable<number> {
  const starts = Array.from(
    { length: Math.ceil(ids.length / BULK_LIMIT) },
    (_, i) => i * BULK_LIMIT,
  );
  return from(starts).pipe(
    concatMap((start) => {
      const batch = ids.slice(start, start + BULK_LIMIT);
      return send(batch).pipe(map(() => start + batch.length));
    }),
  );
}
