import {
  addDaysLocal,
  checkThemeContrast,
  localDateOf,
  parseSnapshot,
  ThemeSchema,
  type LocalText,
  type Snapshot,
} from '@masjid/core';
import type { MosqueContent } from './types';

export type SnapshotIssue = { path: string; message: LocalText };

/** Content that cannot become a valid snapshot. `issues` are written for committee members. */
export class SnapshotBuildError extends Error {
  readonly issues: SnapshotIssue[];
  constructor(issues: SnapshotIssue[]) {
    super(`Snapshot is invalid: ${issues.map((i) => i.path).join(', ')}`);
    this.name = 'SnapshotBuildError';
    this.issues = issues;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** The newest recordings a snapshot carries. */
const AUDIO_LIMIT = 200;

const lt = (id: string, en: string): LocalText => ({ id, en: en || id });
const iso = (s: string) => new Date(s).toISOString();

const PRAYER_NAMES: Record<string, { id: string; en: string }> = {
  subuh: { id: 'Subuh', en: 'Fajr' },
  dzuhur: { id: 'Dzuhur', en: 'Dhuhr' },
  ashar: { id: 'Ashar', en: 'Asr' },
  maghrib: { id: 'Maghrib', en: 'Maghrib' },
  isya: { id: 'Isya', en: 'Isha' },
};

const SECTION_NAMES: Record<string, { id: string; en: string }> = {
  mosque: { id: 'Data masjid', en: 'Mosque details' },
  languages: { id: 'Bahasa', en: 'Languages' },
  prayer: { id: 'Jadwal salat', en: 'Prayer times' },
  iqamah: { id: 'Iqamah', en: 'Iqamah' },
  jumuah: { id: 'Salat Jumat', en: 'Friday prayer' },
  quiet: { id: 'Waktu hening', en: 'Quiet time' },
  screens: { id: 'Layar', en: 'Screens' },
  theme: { id: 'Tema', en: 'Theme' },
  version: { id: 'Versi', en: 'Version' },
  sermon: { id: 'Khutbah Jumat', en: 'Friday sermon' },
  classes: { id: 'Kajian', en: 'Classes' },
  events: { id: 'Agenda', en: 'Events' },
  announcements: { id: 'Pengumuman', en: 'Announcements' },
  quotes: { id: 'Ayat dan hadis', en: 'Verses and hadith' },
  news: { id: 'Berita', en: 'News' },
  photos: { id: 'Foto dan video', en: 'Photos and videos' },
};

/** Turns a zod issue path from `parseSnapshot` into a field path and a bilingual plain-language message. */
function describeIssue(path: (string | number)[]): SnapshotIssue {
  const [a, b, c] = path;
  const prayer = typeof b === 'string' ? PRAYER_NAMES[b] : undefined;

  if (a === 'iqamah' && prayer && typeof b === 'string') {
    const p = `iqamah.${b}`;
    if (c === 'time') {
      return { path: p, message: { id: `Waktu iqamah ${prayer.id} harus berformat JJ:MM, misalnya 19:30.`, en: `${prayer.en} iqamah time must be HH:MM, e.g. 19:30.` } };
    }
    if (c === 'minutes') {
      return { path: p, message: { id: `Jeda iqamah ${prayer.id} harus berupa bilangan bulat menit, 0 atau lebih.`, en: `${prayer.en} iqamah delay must be a whole number of minutes, 0 or more.` } };
    }
    return { path: p, message: { id: `Pengaturan iqamah ${prayer.id} belum lengkap atau tidak valid.`, en: `The ${prayer.en} iqamah setting is incomplete or invalid.` } };
  }
  if (path.length === 1 && (a === 'prayer' || a === 'iqamah' || a === 'jumuah' || a === 'quiet')) {
    const n = SECTION_NAMES[a]!;
    return { path: a, message: { id: `Pengaturan ${n.id.toLowerCase()} belum diisi.`, en: `The ${n.en.toLowerCase()} settings have not been filled in.` } };
  }
  if (a === 'content' && b === 'photos' && c !== undefined && path[3] === 'file') {
    return { path: 'content.photos', message: { id: 'Video harus berformat MP4, dan setiap foto atau video harus punya berkas.', en: 'A video must be an MP4 file, and every photo or video needs a file.' } };
  }
  if (a === 'jumuah') {
    return { path: 'jumuah', message: { id: 'Waktu Jumat harus berformat JJ:MM, misalnya 12:00.', en: 'Friday prayer time must be HH:MM, e.g. 12:00.' } };
  }
  if (a === 'mosque') {
    if (b === 'timezone') return { path: 'mosque.timezone', message: { id: 'Zona waktu masjid tidak dikenal. Pilih zona waktu, misalnya Asia/Jakarta.', en: 'The mosque time zone is not recognised. Choose a time zone, e.g. Asia/Jakarta.' } };
    if (b === 'lat' || b === 'lng') return { path: `mosque.${b}`, message: { id: 'Koordinat lokasi masjid tidak valid.', en: 'The mosque location coordinates are not valid.' } };
    if (b === 'name') return { path: 'mosque.name', message: { id: 'Nama masjid tidak boleh kosong.', en: 'The mosque name cannot be empty.' } };
  }
  if (a === 'prayer') {
    if (b === 'hijriOffset') return { path: 'prayer.hijriOffset', message: { id: 'Koreksi tanggal Hijriah hanya boleh -1, 0, atau 1.', en: 'The Hijri date correction can only be -1, 0 or 1.' } };
    if (b === 'overrides') return { path: 'prayer.overrides', message: { id: 'Ada jadwal salat manual dengan tanggal atau jam yang salah (tanggal TTTT-BB-HH, jam JJ:MM).', en: 'A manual prayer time has a wrong date or time (date YYYY-MM-DD, time HH:MM).' } };
    if (b === 'adjustments') return { path: 'prayer.adjustments', message: { id: 'Koreksi menit waktu salat harus berupa angka.', en: 'Prayer time corrections must be numbers of minutes.' } };
  }
  if (a === 'quiet') {
    return { path: 'quiet', message: { id: 'Pengaturan waktu hening tidak valid. Periksa menit dan tanggal khusus (TTTT-BB-HH, jam JJ:MM).', en: 'The quiet-time settings are not valid. Check the minutes and special dates (YYYY-MM-DD, time HH:MM).' } };
  }
  // Never show a dotted path to the committee: name the section instead.
  const p = path.join('.') || '(root)';
  const key = a === 'content' && typeof b === 'string' ? b : typeof a === 'string' ? a : '';
  const sec = SECTION_NAMES[key];
  return {
    path: p,
    message: sec
      ? { id: `Ada isian yang tidak valid di bagian ${sec.id}. Periksa kembali isiannya.`, en: `Something is not valid in the ${sec.en} section. Please check it.` }
      : { id: 'Ada isian yang tidak valid. Periksa kembali isian masjid.', en: 'Something is not valid. Please check the mosque details.' },
  };
}

function timezoneKnown(tz: string): boolean {
  try {
    return Intl.supportedValuesOf('timeZone').includes(tz);
  } catch {
    return false;
  }
}

/**
 * Builds the snapshot a mosque's screens show, as of `now`. Throws SnapshotBuildError when the
 * content cannot make a valid snapshot, so the previously published version stays live.
 * Items carry their own validity windows (announcement from/until) and the builder drops what is
 * already over; the nightly republish keeps the rest current.
 */
export function buildSnapshot(c: MosqueContent, version: number, now: Date): Snapshot {
  const issues: SnapshotIssue[] = [];
  const tz = c.mosque.timezone;

  if (c.theme.id !== c.mosque.theme_id) {
    issues.push({
      path: 'theme',
      message: { id: 'Tema yang dipilih masjid tidak cocok dengan tema yang dimuat. Pilih ulang tema.', en: 'The mosque\'s chosen theme does not match the loaded theme. Please choose the theme again.' },
    });
  }

  const themeCandidate = ThemeSchema.safeParse(
    c.theme.data && typeof c.theme.data === 'object' ? { ...(c.theme.data as object), id: c.theme.id } : c.theme.data,
  );
  if (!themeCandidate.success) {
    issues.push({
      path: 'theme',
      message: { id: 'Tema tampilan tidak valid atau belum lengkap. Pilih tema lain atau perbaiki tema ini.', en: 'The display theme is invalid or incomplete. Choose another theme or fix this one.' },
    });
  } else {
    const contrast = checkThemeContrast(themeCandidate.data);
    if (!contrast.ok) {
      issues.push({
        path: 'theme',
        message: {
          id: `Warna tema kurang kontras sehingga tulisan sulit dibaca di layar (${contrast.failures.join('; ')}). Ubah warnanya.`,
          en: `The theme colours do not contrast enough to be readable on screen (${contrast.failures.join('; ')}). Change the colours.`,
        },
      });
    }
  }

  if (!timezoneKnown(tz)) {
    issues.push(describeIssue(['mosque', 'timezone']));
    throw new SnapshotBuildError(issues);
  }

  const today = localDateOf(now, tz);
  const nowMs = now.getTime();

  const hidden = (type: 'quote' | 'news' | 'media', id: string) =>
    c.hidden.some((h) => h.item_type === type && h.item_id === id);
  const visiblePlatformOrOwn = (mosqueId: string | null, type: 'quote' | 'media', id: string) =>
    mosqueId === c.mosque.id || (mosqueId === null && !hidden(type, id));

  // Sermon: next on/after today (mosque-local), else the most recent in the last 6 days.
  const dates = [...c.sermons].sort((x, y) => x.date.localeCompare(y.date));
  const upcoming = dates.find((s) => s.date >= today);
  const recentFloor = addDaysLocal(today, -6);
  const recent = [...dates].reverse().find((s) => s.date < today && s.date >= recentFloor);
  const picked = upcoming ?? recent;

  const events = c.events
    .filter((e) => new Date(e.starts_at).getTime() >= nowMs - DAY_MS)
    .sort((x, y) => new Date(x.starts_at).getTime() - new Date(y.starts_at).getTime())
    .slice(0, 8);

  const announcements = c.announcements.filter((a) => !a.ends_at || new Date(a.ends_at).getTime() > nowMs);

  const mediaById = new Map(c.media.map((m) => [m.id, m]));
  // The phone-sized copy of each video (a media row of its own, never in rotation).
  const variantOf = new Map(c.media.flatMap((m) => (m.variant_of ? [[m.variant_of, m] as const] : [])));
  const logo = c.mosque.logo_media_id ? mediaById.get(c.mosque.logo_media_id) : undefined;

  const candidate = {
    version,
    mosque: {
      id: c.mosque.id,
      name: c.mosque.name,
      place: c.mosque.place,
      lat: c.mosque.lat,
      lng: c.mosque.lng,
      timezone: tz,
      ...(logo ? { logo: `${logo.sha256}.${logo.ext}` } : {}),
    },
    languages: {
      primary: c.mosque.lang_primary,
      ...(c.mosque.lang_secondary ? { secondary: c.mosque.lang_secondary } : {}),
    },
    prayer: c.settings.prayer,
    iqamah: c.settings.iqamah,
    jumuah: c.settings.jumuah,
    quiet: c.settings.quiet,
    screens: c.screens.map((s) => ({ id: s.key, name: lt(s.name_id, s.name_en) })),
    content: {
      ...(picked
        ? {
            sermon: { date: picked.date, title: lt(picked.title_id, picked.title_en), khatib: picked.khatib, imam: picked.imam },
          }
        : {}),
      classes: c.classes
        .filter((k) => k.active)
        .map((k) => ({ day: k.day, slot: lt(k.slot_id, k.slot_en), title: lt(k.title_id, k.title_en), teacher: k.teacher })),
      events: events.map((e) => ({ start: iso(e.starts_at), title: lt(e.title_id, e.title_en), place: lt(e.place_id, e.place_en) })),
      announcements: announcements.map((a) => ({
        text: lt(a.text_id, a.text_en),
        screens: a.screen_keys && a.screen_keys.length > 0 ? a.screen_keys : ('all' as const),
        ...(a.starts_at ? { from: iso(a.starts_at) } : {}),
        ...(a.ends_at ? { until: iso(a.ends_at) } : {}),
      })),
      quotes: c.quotes
        .filter((q) => q.active && visiblePlatformOrOwn(q.mosque_id, 'quote', q.id))
        .map((q) => ({ kind: q.kind, ar: q.ar, text: lt(q.text_id, q.text_en), ref: lt(q.ref_id, q.ref_en) })),
      news: c.news
        // Items whose publish_from is still in the future are left out; the nightly republish
        // (Plan 2 Task 9) is what makes them appear on time.
        .filter(
          (n) =>
            !hidden('news', n.id) &&
            (!n.publish_from || new Date(n.publish_from).getTime() <= nowMs) &&
            (!n.publish_until || new Date(n.publish_until).getTime() > nowMs),
        )
        .map((n) => ({
          text: lt(n.text_id, n.text_en),
          ...(n.publish_from ? { from: iso(n.publish_from) } : {}),
          ...(n.publish_until ? { until: iso(n.publish_until) } : {}),
        })),
      audio: [...c.audio]
        .sort((x, y) => (y.date ?? '').localeCompare(x.date ?? '') || y.created_at.localeCompare(x.created_at) || y.id.localeCompare(x.id))
        .slice(0, AUDIO_LIMIT)
        .map((a) => ({
          file: `${a.media.sha256}.${a.media.ext}`,
          title: lt(a.title_id, a.title_en),
          speaker: a.speaker,
          ...(a.date ? { date: a.date } : {}),
          kind: a.kind,
          ...(a.media.duration_s ? { durationS: a.media.duration_s } : {}),
          bytes: a.media.bytes,
        })),
      photos: c.media
        .filter((m) => m.in_rotation && m.kind !== 'audio' && !m.variant_of && visiblePlatformOrOwn(m.mosque_id, 'media', m.id))
        .sort((x, y) => x.sort - y.sort)
        .map((m) => {
          const variant = m.kind === 'video' ? variantOf.get(m.id) : undefined;
          return {
            kind: m.kind,
            file: `${m.sha256}.${m.ext}`,
            name: m.name,
            place: lt(m.place_id, m.place_en),
            credit: m.credit,
            licence: m.licence,
            ...(variant ? { phone: `${variant.sha256}.${variant.ext}` } : {}),
          };
        }),
    },
    theme: themeCandidate.success ? themeCandidate.data : undefined,
  };

  let snapshot: Snapshot | undefined;
  try {
    snapshot = parseSnapshot(candidate);
  } catch (e) {
    const zissues = (e as { issues?: { path: (string | number)[] }[] }).issues;
    if (!zissues) throw e;
    const seen = new Set<string>();
    for (const zi of zissues) {
      // The theme is reported above; its structural errors are not repeated here.
      if (zi.path[0] === 'theme') continue;
      const issue = describeIssue(zi.path);
      const key = `${issue.path}|${issue.message.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        issues.push(issue);
      }
    }
  }

  if (issues.length > 0 || !snapshot) throw new SnapshotBuildError(issues);
  return snapshot;
}
