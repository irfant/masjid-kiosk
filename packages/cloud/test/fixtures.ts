import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { MediaRow, MosqueContent } from '../src/types';

export const THEME = JSON.parse(readFileSync(new URL('../../../themes/langit-nusantara.json', import.meta.url), 'utf8'));

/** Valid content for one mosque with two screens (`main`, `women`) and no media. */
export function sampleContent(mosqueId: string, over: Partial<MosqueContent> = {}): MosqueContent {
  return {
    mosque: {
      id: mosqueId, name: 'Masjid Al-Ikhlas', place: 'Kebayoran Baru', lat: -6.2441, lng: 106.7991,
      timezone: 'Asia/Jakarta', lang_primary: 'id', lang_secondary: 'en', theme_id: 'langit-nusantara', logo_media_id: null,
    },
    settings: {
      prayer: { method: 'kemenag', adjustments: {}, overrides: [], hijriOffset: 0 },
      iqamah: {
        subuh: { mode: 'after', minutes: 10 }, dzuhur: { mode: 'after', minutes: 10 },
        ashar: { mode: 'after', minutes: 10 }, maghrib: { mode: 'after', minutes: 5 },
        isya: { mode: 'after', minutes: 10 },
      },
      jumuah: { time: '12:00' },
      quiet: { dailyMinutes: 8, jumuahMinutes: 40, tarawihMinutes: 75, special: [] },
    },
    screens: [
      { id: `${mosqueId}-s1`, key: 'main', name_id: 'Aula utama', name_en: 'Main hall' },
      { id: `${mosqueId}-s2`, key: 'women', name_id: 'Ruang muslimah', name_en: '' },
    ],
    sermons: [], classes: [], events: [], announcements: [], quotes: [], news: [], media: [], audio: [],
    theme: { id: 'langit-nusantara', data: THEME },
    hidden: [],
    ...over,
  };
}

/** A random "photo": bytes plus the media row that describes them. */
export function photo(mosqueId: string | null, id: string, sort = 0): { body: Uint8Array; row: MediaRow } {
  const body = new Uint8Array(randomBytes(64 + sort));
  const sha256 = createHash('sha256').update(body).digest('hex');
  return {
    body,
    row: {
      id, mosque_id: mosqueId, kind: 'image', sha256, ext: 'jpg', bytes: body.byteLength,
      name: `Foto ${id}`, place_id: 'Demak', place_en: '', credit: 'Panitia', licence: 'CC BY 4.0',
      in_rotation: true, sort, variant_of: null, duration_s: null,
    },
  };
}

/** A random file of any kind: bytes plus its media row. */
export function mediaFile(
  mosqueId: string | null, id: string, kind: 'video' | 'audio', over: Partial<MediaRow> = {},
): { body: Uint8Array; row: MediaRow } {
  const body = new Uint8Array(randomBytes(80));
  const sha256 = createHash('sha256').update(body).digest('hex');
  const ext = kind === 'video' ? 'mp4' : 'mp3';
  return {
    body,
    row: {
      id, mosque_id: mosqueId, kind, sha256, ext, bytes: body.byteLength, name: `${kind} ${id}`, place_id: '', place_en: '',
      credit: '', licence: '', in_rotation: kind === 'video', sort: 0, variant_of: null, duration_s: null, ...over,
    },
  };
}
