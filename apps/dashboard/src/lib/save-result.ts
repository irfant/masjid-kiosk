import type { LocalText } from '@masjid/core';

/** A problem found while saving or publishing, in plain language for committee members. */
export type Issue = { path: string; message: LocalText };

/**
 * What a save action returns to the page (serialisable). `saved` tells a failure to publish
 * ("saved, but not sent to the screens") from content that was never saved.
 */
export type SaveResult = { ok: true; version: number } | { ok: false; saved: boolean; issues: Issue[] };

export const lt = (id: string, en: string): LocalText => ({ id, en });

/** The outcome of an action that does not publish by itself (pairing, members, a new mosque). */
export type ActionResult = { ok: true; message: LocalText } | { ok: false; issues: Issue[] };

/**
 * A platform-wide save (Admin Platform quotes and news): saved, then every mosque republished
 * one by one. `failures` names each mosque whose publish failed (its screens keep the old version).
 */
export type AdminSaveResult =
  | { ok: true; published: number; failures: { name: string; issues: Issue[] }[] }
  | { ok: false; issues: Issue[] };

export const refusal = (id: string, en: string): { ok: false; issues: Issue[] } => ({ ok: false, issues: [{ path: '', message: lt(id, en) }] });

/**
 * The id of the form field an issue path belongs to (for the toast's link), or null when no
 * field maps. Paths follow the snapshot's: `iqamah.maghrib`, `jumuah`, `prayer.hijriOffset`,
 * `mosque.lat`, `languages`, ...
 */
export function fieldIdForPath(path: string): string | null {
  const p = path.split('.');
  switch (p[0]) {
    case 'iqamah':
      return p[1] ? `f-iqamah-${p[1]}` : 'f-iqamah-subuh';
    case 'jumuah':
      return 'f-jumuah';
    case 'quiet':
      return p[1] === 'jumuahMinutes' ? 'f-quiet-jumuah' : p[1] === 'tarawihMinutes' ? 'f-quiet-tarawih' : 'f-quiet-daily';
    case 'prayer':
      if (p[1] === 'hijriOffset') return 'f-hijri';
      return p[1] === 'adjustments' ? `f-adj-${p[2] ?? 'subuh'}` : null;
    case 'mosque': {
      const f = p[1];
      if (f === 'name') return 'f-name';
      if (f === 'place') return 'f-place';
      if (f === 'lat') return 'f-lat';
      if (f === 'lng') return 'f-lng';
      if (f === 'timezone') return 'f-tz';
      return null;
    }
    case 'network':
      return p[1] === 'password' ? 'f-wifi-password' : 'f-wifi-ssid';
    case 'languages':
      return 'f-lang-secondary';
    case 'field':
      // content forms: `field.<draft key>`; the control's id is `f-<draft key>`
      return p[1] ? `f-${p[1]}` : null;
    default:
      return null;
  }
}
