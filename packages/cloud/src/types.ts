// Row shapes mirror supabase/migrations/20261123000001_core.sql. Timestamps arrive as ISO strings,
// `date` columns as YYYY-MM-DD, jsonb columns as unknown JSON (validated by the snapshot builder).

export type MosqueRow = {
  id: string;
  name: string;
  place: string;
  lat: number;
  lng: number;
  timezone: string;
  lang_primary: 'id' | 'en';
  lang_secondary: 'id' | 'en' | null;
  theme_id: string;
  logo_media_id: string | null;
};

export type SettingsRow = { prayer: unknown; iqamah: unknown; jumuah: unknown; quiet: unknown };
export type ScreenRow = { id: string; key: string; name_id: string; name_en: string };
export type SermonRow = { id: string; date: string; title_id: string; title_en: string; khatib: string; imam: string };
export type ClassRow = {
  id: string;
  day: number;
  slot_id: string;
  slot_en: string;
  title_id: string;
  title_en: string;
  teacher: string;
  active: boolean;
};
export type EventRow = { id: string; starts_at: string; title_id: string; title_en: string; place_id: string; place_en: string };
export type AnnouncementRow = {
  id: string;
  text_id: string;
  text_en: string;
  /** null = all screens */
  screen_keys: string[] | null;
  starts_at: string | null;
  ends_at: string | null;
};
export type QuoteRow = {
  id: string;
  /** null = platform quote */
  mosque_id: string | null;
  kind: 'verse' | 'hadith';
  ar: string;
  text_id: string;
  text_en: string;
  ref_id: string;
  ref_en: string;
  active: boolean;
};
export type NewsRow = { id: string; text_id: string; text_en: string; publish_from: string | null; publish_until: string | null };
export type MediaRow = {
  id: string;
  /** null = platform media */
  mosque_id: string | null;
  kind: 'image' | 'video' | 'audio';
  sha256: string;
  ext: string;
  bytes: number;
  name: string;
  place_id: string;
  place_en: string;
  credit: string;
  licence: string;
  in_rotation: boolean;
  sort: number;
  /** The original video this row is the phone-sized copy of (variants are never in rotation). */
  variant_of: string | null;
  duration_s: number | null;
};
/** A recording of a sermon or class; its file is the `media` row (kind 'audio'). */
export type AudioItemRow = {
  id: string;
  media_id: string;
  kind: 'sermon' | 'class' | 'other';
  title_id: string;
  title_en: string;
  speaker: string;
  date: string | null;
  created_at: string;
};
export type HiddenItem = { item_type: 'quote' | 'news' | 'media'; item_id: string };

/** Everything the publisher reads for one mosque (platform quotes, news and media included). */
export type MosqueContent = {
  mosque: MosqueRow;
  settings: SettingsRow;
  screens: ScreenRow[];
  sermons: SermonRow[];
  classes: ClassRow[];
  events: EventRow[];
  announcements: AnnouncementRow[];
  quotes: QuoteRow[];
  news: NewsRow[];
  media: MediaRow[];
  audio: Array<AudioItemRow & { media: MediaRow }>;
  theme: { id: string; data: unknown };
  hidden: HiddenItem[];
};

// ------------------------------------------------------------------ devices and pairing

/** What a hub reports in its heartbeat (stored as devices.health). */
export type DeviceHealth = {
  softwareVersion: string;
  freeDiskMB?: number;
  cpuTempC?: number | null;
  memAvailableMB?: number;
  clock?: { state: 'trusted' | 'unverified' | 'untrusted'; reason: string };
  lastSyncAt?: string | null;
  lastVersion?: number | null;
  /** Phones currently on the hotspot (a number only), null when unknown. */
  phones?: number | null;
};

/** A devices row as server code sees it. token_hash is never returned from CloudDb. */
export type DeviceRow = {
  id: string;
  /** null until paired */
  mosque_id: string | null;
  role: 'hub' | 'player';
  screen_id: string | null;
  name: string;
  paired_at: string | null;
  last_heartbeat_at: string | null;
  last_version: number | null;
  software_version: string | null;
  health: unknown;
  revoked_at: string | null;
};

/** A pairings row (service role only). */
export type PairingRow = {
  code: string;
  device_id: string;
  secret_hash: string;
  expires_at: string;
  claimed_mosque_id: string | null;
  claimed_at: string | null;
  /** The plaintext device token, only between claim and the hub's first status call. */
  token_once: string | null;
};

/** One media file of a published snapshot, as handed to devices. */
export type PublishedMedia = {
  file: string;
  sha256: string;
  bytes: number;
  /** Storage key under the private bucket (`media/<owner>/<file>`). Absent in versions published before P2-R7. */
  key?: string;
};

/** The hotspot's name and password as handed to a hub. Never part of a snapshot. */
export type NetworkSettings = { ssid: string; password: string | null };
