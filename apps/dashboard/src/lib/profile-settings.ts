import { lt, type Issue } from './save-result';

// The mosque profile as the Profil form edits it. Pure: the form and the save action share it.

/** The three Indonesian time zones the dashboard offers, by their abbreviation. */
export const TIMEZONES = [
  { abbr: 'WIB', iana: 'Asia/Jakarta' },
  { abbr: 'WITA', iana: 'Asia/Makassar' },
  { abbr: 'WIT', iana: 'Asia/Jayapura' },
] as const;
export type OfferedTimezone = (typeof TIMEZONES)[number]['iana'];

/** Roughly Indonesia. Coordinates outside it only get a warning in the form. */
export const INDONESIA_BOUNDS = { latMin: -11, latMax: 6, lngMin: 95, lngMax: 141 } as const;

export function outsideIndonesia(lat: number, lng: number): boolean {
  const b = INDONESIA_BOUNDS;
  return lat < b.latMin || lat > b.latMax || lng < b.lngMin || lng > b.lngMax;
}

export type ProfileDraft = {
  name: string;
  place: string;
  lat: string;
  lng: string;
  timezone: string;
  langPrimary: string;
  /** '' = no second language. */
  langSecondary: string;
};

export type ProfileRow = {
  name: string;
  place: string;
  lat: number;
  lng: number;
  timezone: OfferedTimezone;
  lang_primary: 'id' | 'en';
  lang_secondary: 'id' | 'en' | null;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const DECIMAL = /^[+-]?\d{1,3}(\.\d{1,10})?$/;

export function validateProfileDraft(input: unknown): { ok: true; row: ProfileRow } | { ok: false; issues: Issue[] } {
  const d = isObj(input) ? input : {};
  const issues: Issue[] = [];

  const name = str(d.name);
  if (name === '' || name.length > 120) {
    issues.push({ path: 'mosque.name', message: lt('Nama masjid wajib diisi (paling banyak 120 huruf).', 'The mosque name is required (at most 120 characters).') });
  }
  const place = str(d.place);
  if (place.length > 200) {
    issues.push({ path: 'mosque.place', message: lt('Alamat atau daerah terlalu panjang (paling banyak 200 huruf).', 'The address or area is too long (at most 200 characters).') });
  }

  const coord = (raw: string, path: 'mosque.lat' | 'mosque.lng', limit: number, labelId: string, labelEn: string): number => {
    const n = Number(raw);
    if (!DECIMAL.test(raw) || Math.abs(n) > limit) {
      issues.push({ path, message: lt(`${labelId} harus berupa angka antara -${limit} dan ${limit}.`, `${labelEn} must be a number between -${limit} and ${limit}.`) });
      return 0;
    }
    return n;
  };
  const lat = coord(str(d.lat), 'mosque.lat', 90, 'Lintang', 'Latitude');
  const lng = coord(str(d.lng), 'mosque.lng', 180, 'Bujur', 'Longitude');

  const tz = TIMEZONES.find((z) => z.iana === str(d.timezone));
  if (!tz) {
    issues.push({ path: 'mosque.timezone', message: lt('Pilih zona waktu: WIB, WITA, atau WIT.', 'Choose a time zone: WIB, WITA or WIT.') });
  }

  const primary = str(d.langPrimary);
  const secondary = str(d.langSecondary);
  const isLang = (v: string): v is 'id' | 'en' => v === 'id' || v === 'en';
  if (!isLang(primary) || (secondary !== '' && (!isLang(secondary) || secondary === primary))) {
    issues.push({
      path: 'languages',
      message: lt('Bahasa utama harus Indonesia atau Inggris, dan bahasa kedua harus berbeda dari bahasa utama.', 'The main language must be Indonesian or English, and the second language must differ from it.'),
    });
  }

  if (issues.length > 0 || !tz || !isLang(primary)) return { ok: false, issues };
  return { ok: true, row: { name, place, lat, lng, timezone: tz.iana, lang_primary: primary, lang_secondary: secondary === '' ? null : (secondary as 'id' | 'en') } };
}
