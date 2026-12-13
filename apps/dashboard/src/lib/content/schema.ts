import { addDaysLocal, localDateOf, zonedTimeToInstant } from '@masjid/core';
import { z } from 'zod';
import { formatTime } from '@/lib/format';
import { lt, type Issue } from '@/lib/save-result';

// The content tables the committee edits (sermons, classes, events, announcements, quotes): one zod
// schema per table, shared by the forms (client-side check) and the server actions (the real check).
//
// A schema reads a *draft*: what the form holds, all strings/booleans, with dates and times as the
// mosque's wall clock ("2026-12-06T08:00" in the mosque's zone). It produces the database row
// (columns only, no id and no mosque_id). Indonesian text is required and trimmed; English is
// optional ('' = no English, the screens fall back to Indonesian). Lengths are what fits a TV.

export const CONTENT_TABLES = ['sermons', 'classes', 'events', 'announcements', 'quotes'] as const;
export type ContentTable = (typeof CONTENT_TABLES)[number];
export const isContentTable = (v: unknown): v is ContentTable => CONTENT_TABLES.includes(v as ContentTable);

export type Draft = Record<string, unknown>;
export type ContentRow = Record<string, unknown>;
/** What a schema needs to know about the mosque: its time zone and its screens' keys. */
export type ContentCtx = { tz: string; screenKeys: readonly string[] };

export const LIMITS = { title: 90, person: 90, place: 90, slot: 40, announcement: 160, arabic: 300, translation: 300, reference: 90 } as const;

/** Zod messages carry a bilingual message as JSON; `issuesOf` turns them back into `LocalText`. */
const m = (id: string, en: string) => JSON.stringify({ id, en });

const required = (id: string, en: string) => m(`${id} wajib diisi.`, `${en} is required.`);
const tooLong = (id: string, en: string, max: number) => m(`${id} terlalu panjang (paling banyak ${max} huruf).`, `${en} is too long (at most ${max} characters).`);

/** Required Indonesian text: trimmed, not empty. */
const req = (id: string, en: string, max: number) =>
  z.string({ required_error: required(id, en), invalid_type_error: required(id, en) }).trim().min(1, required(id, en)).max(max, tooLong(id, en, max));
/** Optional text: trimmed, '' when missing. */
const opt = (id: string, en: string, max: number) =>
  z.string({ invalid_type_error: tooLong(id, en, max) }).trim().max(max, tooLong(id, en, max)).optional().default('');

function validYmd(s: string): boolean {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!mt) return false;
  const d = new Date(Date.UTC(Number(mt[1]), Number(mt[2]) - 1, Number(mt[3])));
  return d.toISOString().slice(0, 10) === s;
}
const dateField = (id: string, en: string) =>
  z.string({ required_error: required(id, en), invalid_type_error: required(id, en) }).trim().min(1, required(id, en)).refine(validYmd, m(`${id} tidak valid.`, `${en} is not valid.`));

const LOCAL_DT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
const validLocalDt = (s: string) => {
  const mt = LOCAL_DT.exec(s);
  return !!mt && validYmd(mt[1]!);
};
const instantOf = (local: string, tz: string): Date => zonedTimeToInstant(local.slice(0, 10), local.slice(11, 16), tz);

const dtRequired = (id: string, en: string) =>
  z.string({ required_error: required(id, en), invalid_type_error: required(id, en) }).trim().min(1, required(id, en)).refine(validLocalDt, m(`${id} tidak valid.`, `${en} is not valid.`));
const dtOptional = (id: string, en: string) =>
  z.string({ invalid_type_error: m(`${id} tidak valid.`, `${en} is not valid.`) }).trim().optional().default('').refine((s) => s === '' || validLocalDt(s), m(`${id} tidak valid.`, `${en} is not valid.`));

const flag = (def: boolean) => z.boolean({ invalid_type_error: m('Pilihan tidak valid.', 'The choice is not valid.') }).optional().default(def);

function sermons() {
  return z.object({
    date: dateField('Tanggal khutbah', 'Sermon date'),
    title_id: req('Judul', 'Title', LIMITS.title),
    title_en: opt('Judul (Inggris)', 'Title (English)', LIMITS.title),
    khatib: opt('Nama khatib', 'Khatib name', LIMITS.person),
    imam: opt('Nama imam', 'Imam name', LIMITS.person),
  });
}

function classes() {
  return z.object({
    day: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v),
      z.number({ required_error: required('Hari', 'Day'), invalid_type_error: required('Hari', 'Day') }).int().min(0, m('Hari tidak valid.', 'The day is not valid.')).max(6, m('Hari tidak valid.', 'The day is not valid.')),
    ),
    slot_id: req('Waktu kajian', 'Class time', LIMITS.slot),
    slot_en: opt('Waktu kajian (Inggris)', 'Class time (English)', LIMITS.slot),
    title_id: req('Judul', 'Title', LIMITS.title),
    title_en: opt('Judul (Inggris)', 'Title (English)', LIMITS.title),
    teacher: opt('Nama pengajar', 'Teacher name', LIMITS.person),
    active: flag(true),
  });
}

function events(ctx: ContentCtx) {
  return z
    .object({
      starts: dtRequired('Waktu acara', 'Event time'),
      title_id: req('Judul', 'Title', LIMITS.title),
      title_en: opt('Judul (Inggris)', 'Title (English)', LIMITS.title),
      place_id: opt('Tempat', 'Place', LIMITS.place),
      place_en: opt('Tempat (Inggris)', 'Place (English)', LIMITS.place),
    })
    .transform(({ starts, ...rest }) => ({ starts_at: instantOf(starts, ctx.tz).toISOString(), ...rest }));
}

function announcements(ctx: ContentCtx) {
  return z
    .object({
      text_id: req('Teks pengumuman', 'Announcement text', LIMITS.announcement),
      text_en: opt('Teks pengumuman (Inggris)', 'Announcement text (English)', LIMITS.announcement),
      allScreens: flag(true),
      screens: z.array(z.string(), { invalid_type_error: m('Pilihan layar tidak valid.', 'The screen choice is not valid.') }).optional().default([]),
      starts: dtOptional('Waktu mulai', 'Start time'),
      ends: dtOptional('Waktu selesai', 'End time'),
    })
    .superRefine((v, c) => {
      if (!v.allScreens) {
        const unique = [...new Set(v.screens)];
        if (unique.length === 0) {
          c.addIssue({ code: 'custom', path: ['screens'], message: m('Pilih minimal satu layar, atau pilih Semua layar.', 'Choose at least one screen, or choose All screens.') });
        } else if (unique.some((k) => !ctx.screenKeys.includes(k))) {
          c.addIssue({ code: 'custom', path: ['screens'], message: m('Ada layar yang tidak dikenal di masjid ini. Muat ulang halaman lalu pilih lagi.', 'A screen is not known at this mosque. Reload the page and choose again.') });
        }
      }
      if (v.starts && v.ends && instantOf(v.ends, ctx.tz).getTime() <= instantOf(v.starts, ctx.tz).getTime()) {
        c.addIssue({ code: 'custom', path: ['ends'], message: m('Waktu selesai harus setelah waktu mulai.', 'The end time must be after the start time.') });
      }
    })
    .transform((v) => ({
      text_id: v.text_id,
      text_en: v.text_en,
      screen_keys: v.allScreens ? null : [...new Set(v.screens)],
      starts_at: v.starts ? instantOf(v.starts, ctx.tz).toISOString() : null,
      ends_at: v.ends ? instantOf(v.ends, ctx.tz).toISOString() : null,
    }));
}

function quotes() {
  return z.object({
    kind: z.enum(['verse', 'hadith'], { errorMap: () => ({ message: m('Pilih ayat atau hadits.', 'Choose verse or hadith.') }) }),
    ar: opt('Teks Arab', 'Arabic text', LIMITS.arabic),
    text_id: req('Terjemahan', 'Translation', LIMITS.translation),
    text_en: opt('Terjemahan (Inggris)', 'Translation (English)', LIMITS.translation),
    ref_id: req('Sumber', 'Source', LIMITS.reference),
    ref_en: opt('Sumber (Inggris)', 'Source (English)', LIMITS.reference),
    active: flag(true),
  });
}

function schemaFor(table: ContentTable, ctx: ContentCtx): z.ZodType<ContentRow, z.ZodTypeDef, unknown> {
  switch (table) {
    case 'sermons': return sermons();
    case 'classes': return classes();
    case 'events': return events(ctx);
    case 'announcements': return announcements(ctx);
    case 'quotes': return quotes();
  }
}

/** Turns zod's issues into form issues: `field.<draft key>` paths and bilingual plain-language messages. */
function issuesOf(error: z.ZodError): Issue[] {
  const seen = new Set<string>();
  const out: Issue[] = [];
  for (const i of error.issues) {
    const path = `field.${i.path[0] ?? ''}`;
    let message = lt('Isian ini belum benar. Periksa kembali.', 'This field is not right. Please check it.');
    try {
      const j = JSON.parse(i.message) as { id?: unknown; en?: unknown };
      if (typeof j.id === 'string' && typeof j.en === 'string') message = { id: j.id, en: j.en };
    } catch {
      /* a zod default message: keep the generic one */
    }
    if (seen.has(path)) continue; // one message per field
    seen.add(path);
    out.push({ path, message });
  }
  return out;
}

export type ParseResult = { ok: true; row: ContentRow } | { ok: false; issues: Issue[] };

/** Validates a draft for `table` and returns the database row (without id and mosque_id). */
export function parseDraft(table: ContentTable, draft: unknown, ctx: ContentCtx): ParseResult {
  const input = typeof draft === 'object' && draft !== null && !Array.isArray(draft) ? draft : {};
  const r = schemaFor(table, ctx).safeParse(input);
  return r.success ? { ok: true, row: r.data } : { ok: false, issues: issuesOf(r.error) };
}

// ------------------------------------------------------------------------------- drafts

const nextFriday = (now: Date, tz: string): string => {
  const today = localDateOf(now, tz);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDaysLocal(today, (5 - dow + 7) % 7);
};

/** A blank form for a new item. A new sermon starts on the coming Friday. */
export function emptyDraft(table: ContentTable, ctx: ContentCtx, now: Date = new Date()): Draft {
  switch (table) {
    case 'sermons': return { date: nextFriday(now, ctx.tz), title_id: '', title_en: '', khatib: '', imam: '' };
    case 'classes': return { day: '1', slot_id: '', slot_en: '', title_id: '', title_en: '', teacher: '', active: true };
    case 'events': return { starts: '', title_id: '', title_en: '', place_id: '', place_en: '' };
    case 'announcements': return { text_id: '', text_en: '', allScreens: true, screens: [], starts: '', ends: '' };
    case 'quotes': return { kind: 'verse', ar: '', text_id: '', text_en: '', ref_id: '', ref_en: '', active: true };
  }
}

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
/** A stored instant as a datetime-local value (YYYY-MM-DDTHH:MM) in `tz`; '' when absent. */
export const localDt = (iso: unknown, tz: string): string => {
  if (typeof iso !== 'string') return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${localDateOf(d, tz)}T${formatTime(d, tz)}`;
};

/** A stored row as the edit form holds it (times in the mosque's zone). */
export function rowToDraft(table: ContentTable, row: ContentRow, tz: string): Draft {
  switch (table) {
    case 'sermons':
      return { date: s(row.date), title_id: s(row.title_id), title_en: s(row.title_en), khatib: s(row.khatib), imam: s(row.imam) };
    case 'classes':
      return { day: String(row.day ?? '1'), slot_id: s(row.slot_id), slot_en: s(row.slot_en), title_id: s(row.title_id), title_en: s(row.title_en), teacher: s(row.teacher), active: row.active !== false };
    case 'events':
      return { starts: localDt(row.starts_at, tz), title_id: s(row.title_id), title_en: s(row.title_en), place_id: s(row.place_id), place_en: s(row.place_en) };
    case 'announcements': {
      const keys = Array.isArray(row.screen_keys) ? (row.screen_keys as string[]) : null;
      return { text_id: s(row.text_id), text_en: s(row.text_en), allScreens: keys === null, screens: keys ?? [], starts: localDt(row.starts_at, tz), ends: localDt(row.ends_at, tz) };
    }
    case 'quotes':
      return { kind: row.kind === 'hadith' ? 'hadith' : 'verse', ar: s(row.ar), text_id: s(row.text_id), text_en: s(row.text_en), ref_id: s(row.ref_id), ref_en: s(row.ref_en), active: row.active !== false };
  }
}
