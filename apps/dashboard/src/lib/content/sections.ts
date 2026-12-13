import type { ContentTable } from './schema';

/** The dashboard page (folder) of each content table. */
export const CONTENT_SLUG: Record<ContentTable, 'khutbah' | 'kajian' | 'agenda' | 'pengumuman' | 'kutipan'> = {
  sermons: 'khutbah',
  classes: 'kajian',
  events: 'agenda',
  announcements: 'pengumuman',
  quotes: 'kutipan',
};

/** The columns each list reads (explicit, never `select *`). */
export const CONTENT_COLUMNS: Record<ContentTable, string> = {
  sermons: 'id, date, title_id, title_en, khatib, imam',
  classes: 'id, day, slot_id, slot_en, title_id, title_en, teacher, active',
  events: 'id, starts_at, title_id, title_en, place_id, place_en',
  announcements: 'id, text_id, text_en, screen_keys, starts_at, ends_at',
  quotes: 'id, mosque_id, kind, ar, text_id, text_en, ref_id, ref_en, active',
};
