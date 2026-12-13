/**
 * Where the page finds /api/* and /media/*. On the hub they are at the root (''). The dashboard
 * hosts the same bundle as a TV preview under /preview/<mosque id> and says so with
 * <meta name="masjid-api-base" content="/preview/<id>">. Only a plain same-origin path is
 * accepted (segments of letters, digits, '-' and '_'); anything else falls back to ''.
 */
const SAFE = /^(\/[A-Za-z0-9_-]+)+$/;

export function apiBase(doc: Document = document): string {
  const raw = doc.querySelector('meta[name="masjid-api-base"]')?.getAttribute('content')?.trim() ?? '';
  const v = raw.replace(/\/+$/, '');
  return SAFE.test(v) ? v : '';
}

/** `path` (starting with '/') under the API base. */
export const apiUrl = (path: string, doc?: Document) => `${apiBase(doc)}${path}`;
