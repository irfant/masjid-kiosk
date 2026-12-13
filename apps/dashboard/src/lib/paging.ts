// Lists read from the database are bounded: PostgREST answers at most 1,000 rows (max_rows), so
// an unbounded read would silently drop rows. Lists are read newest first, LIST_STEP at a time;
// "Tampilkan lebih banyak" asks for LIST_STEP more (`?n=`), up to LIST_MAX.

export const LIST_STEP = 100;
export const LIST_MAX = 500;

/** The `n` search parameter as a list size: a multiple of LIST_STEP in [LIST_STEP, LIST_MAX]. */
export function listLimit(raw: unknown): number {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const n = typeof v === 'string' && /^\d{1,6}$/.test(v) ? Number(v) : LIST_STEP;
  return Math.min(LIST_MAX, Math.max(LIST_STEP, Math.ceil(n / LIST_STEP) * LIST_STEP));
}

/** A bounded list: the rows, and whether the database holds more than were read. */
export type Bounded<T> = { rows: T[]; more: boolean };

/** Rows read with `.limit(limit + 1)`: the extra row only says there are more. */
export function bounded<T>(rows: readonly T[] | null, limit: number): Bounded<T> {
  const all = rows ?? [];
  return { rows: all.slice(0, limit), more: all.length > limit };
}

/** The `?n=` of the next, longer list, or null at LIST_MAX. */
export const nextLimit = (limit: number): number | null => (limit + LIST_STEP <= LIST_MAX ? limit + LIST_STEP : null);

/** Admin Platform's mosque list: pages of this many, by name (`?hal=`). */
export const MOSQUE_PAGE_SIZE = 100;

/** The `hal` search parameter as a 1-based page number. */
export function pageNumber(raw: unknown): number {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const n = typeof v === 'string' && /^\d{1,6}$/.test(v) ? Number(v) : 1;
  return Math.max(1, n);
}

/** Rows read per request by readAllPages: below PostgREST's max_rows (1000). */
export const READ_PAGE = 500;

/**
 * Every row of a query, read READ_PAGE at a time with `.range()` until a short page, so a list
 * longer than 1,000 rows is never cut off. `page(from, to)` must order deterministically.
 */
export async function readAllPages<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += READ_PAGE) {
    const r = await page(from, from + READ_PAGE - 1);
    if (r.error) throw new Error(`${what} failed (${r.error.code ?? 'unknown'})`);
    const rows = (r.data ?? []) as T[];
    out.push(...rows);
    if (rows.length < READ_PAGE) return out;
  }
}

/** The admin home picker lists this many mosques; the rest are in Admin Platform → Masjid. */
export const PICKER_LIMIT = 100;
