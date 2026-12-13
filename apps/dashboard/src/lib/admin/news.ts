import { zonedTimeToInstant } from '@masjid/core';
import { lt, type Issue } from '@/lib/save-result';

// Platform news (the ticker every mosque shows unless hidden). Times are entered in WIB.

export const NEWS_TZ = 'Asia/Jakarta';
export const NEWS_MAX = 160;

export type NewsDraft = { text_id: string; text_en: string; from: string; until: string };
export type NewsRow = { text_id: string; text_en: string; publish_from: string | null; publish_until: string | null };

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const instant = (local: string) => zonedTimeToInstant(local.slice(0, 10), local.slice(11, 16), NEWS_TZ);

export function parseNewsDraft(input: unknown): { ok: true; row: NewsRow } | { ok: false; issues: Issue[] } {
  const d = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const issues: Issue[] = [];
  const text_id = str(d.text_id);
  const text_en = str(d.text_en);
  if (text_id === '' || text_id.length > NEWS_MAX) {
    issues.push({ path: 'field.text_id', message: lt(`Teks berita wajib diisi, paling banyak ${NEWS_MAX} huruf.`, `The news text is required, at most ${NEWS_MAX} characters.`) });
  }
  if (text_en.length > NEWS_MAX) {
    issues.push({ path: 'field.text_en', message: lt(`Teks berita (Inggris) paling banyak ${NEWS_MAX} huruf.`, `The news text (English) is at most ${NEWS_MAX} characters.`) });
  }
  const from = str(d.from);
  const until = str(d.until);
  for (const [k, v] of [['from', from], ['until', until]] as const) {
    if (v !== '' && !LOCAL.test(v)) issues.push({ path: `field.${k}`, message: lt('Tanggal dan jam tidak valid.', 'The date and time are not valid.') });
  }
  if (issues.length) return { ok: false, issues };
  const f = from ? instant(from) : null;
  const u = until ? instant(until) : null;
  if (f && u && u.getTime() <= f.getTime()) {
    return { ok: false, issues: [{ path: 'field.until', message: lt('Waktu berhenti harus setelah waktu mulai.', 'The end time must be after the start time.') }] };
  }
  return { ok: true, row: { text_id, text_en, publish_from: f?.toISOString() ?? null, publish_until: u?.toISOString() ?? null } };
}
