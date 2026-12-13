import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeviceRow, MosqueContent, NetworkSettings, PairingRow, PublishedMedia } from './types';

export type ClaimResult =
  | { ok: true; deviceId: string }
  | { ok: false; reason: 'not_found' | 'expired' | 'already_claimed' | 'rate_limited' };

export type DeviceSeenPatch = {
  last_heartbeat_at?: Date;
  last_version?: number;
  software_version?: string;
  health?: unknown;
};

/** Unpaired devices (from pairStart) older than this are deleted on the next pairStart. */
export const UNPAIRED_DEVICE_TTL_MS = 60 * 60 * 1000;
/** A claimed pairing's plaintext token is wiped this long after the claim if no hub took it. */
export const TOKEN_HANDOVER_MS = 15 * 60 * 1000;
/** Failed claims per mosque allowed in CLAIM_WINDOW_MS before claims answer 'rate_limited'. */
export const CLAIM_FAILURE_LIMIT = 10;
export const CLAIM_WINDOW_MS = 15 * 60 * 1000;

/**
 * Everything publishing and the device API read or write. Server-only: SupabaseCloudDb runs
 * with the service-role client (RLS bypassed), so callers must have checked the user's rights
 * (e.g. owner of the mosque) before calling anything that changes a mosque.
 */
export interface CloudDb {
  /**
   * The rows the snapshot builder needs at `now`, or null when the mosque does not exist. Rows
   * that cannot be on a screen at `now` may be left out (events older than a day, ended
   * announcements, news outside its window, sermons older than a week, inactive quotes): the
   * database answers at most 1,000 rows per query (PostgREST max_rows), so old rows must never
   * crowd out current ones.
   */
  loadMosqueContent(mosqueId: string, now?: Date): Promise<MosqueContent | null>;
  mosquePublicKey(mosqueId: string): Promise<string | null>;
  /**
   * The hotspot's name and password for a hub. The name defaults to `Masjid <name> – Info`
   * (at most 32 bytes); the password is null when none is set (an open network). Read from
   * mosque_network (owner-only), never from a snapshot.
   */
  mosqueNetwork(mosqueId: string): Promise<NetworkSettings>;
  /** Allocates the next version number. Does not change the published version. */
  nextVersion(mosqueId: string): Promise<number>;
  /**
   * Marks `version` as published (never moving backwards) with its media list. Clears
   * last_error unless it was written by an attempt that started after `at` (this attempt's
   * start). Returns the published version afterwards, which is higher than `version` when a
   * newer publish finished first.
   */
  recordPublish(mosqueId: string, version: number, actor: string | null, media: PublishedMedia[], at: Date): Promise<number>;
  /** Stores the error of a publish attempt that started at `at`. */
  recordPublishError(mosqueId: string, message: string, at: Date): Promise<void>;
  /** The published version (0 = never) and its media, or null when the mosque does not exist. */
  publishedState(mosqueId: string): Promise<{ version: number; media: PublishedMedia[] } | null>;
  screenIdByKey(mosqueId: string, key: string): Promise<string | null>;
  /** The key of the screen a device is on (`main`, `women`, ...), or null when it has none. */
  deviceScreenKey(deviceId: string): Promise<string | null>;

  /**
   * Creates an unpaired hub and its pairing; 'code_taken' when the code is in use. Housekeeping
   * first: deletes unpaired devices older than an hour and wipes plaintext tokens claimed more
   * than 15 minutes ago.
   */
  createPairing(row: { code: string; secretHash: string; expiresAt: Date; softwareVersion: string; now: Date }): Promise<{ deviceId: string } | 'code_taken'>;
  getPairingByDevice(deviceId: string): Promise<PairingRow | null>;
  /** Unclaimed pairings that have not expired at `now` (all mosques). */
  countPendingPairings(now: Date): Promise<number>;
  /**
   * Atomically: only an unclaimed, unexpired code; pairs the device and stores the token for one
   * handover. Each failure is recorded against the mosque; with CLAIM_FAILURE_LIMIT failures in
   * the last CLAIM_WINDOW_MS the answer is 'rate_limited' without looking at the code. Throws
   * when `screenId` is not a screen of `mosqueId`.
   */
  claimPairing(
    code: string, mosqueId: string, screenId: string | null, tokenHash: string, tokenOnce: string, now: Date, actor?: string | null,
  ): Promise<ClaimResult>;
  /** Returns the claimed pairing's plaintext token once and nulls it atomically; null afterwards. */
  takeTokenOnce(deviceId: string): Promise<string | null>;

  deviceByTokenHash(hash: string): Promise<DeviceRow | null>;
  updateDeviceSeen(id: string, patch: DeviceSeenPatch): Promise<void>;
  /** Revokes a device of that mosque (token hash cleared). False when no such device in that mosque. */
  revokeDevice(id: string, mosqueId: string, now: Date): Promise<boolean>;
}

/**
 * Bounds of the content reads (each far below PostgREST's max_rows = 1000). The builder shows
 * at most 8 events; the others are generous ceilings that a real mosque never reaches, and when
 * one is reached the NEWEST rows are kept.
 */
export const CONTENT_LIMITS = { sermons: 60, events: 50, announcements: 200, quotes: 500, news: 200, audio: 200 } as const;

/** WPA2 and Wi-Fi limit an SSID to 32 bytes. */
export const SSID_MAX_BYTES = 32;

/** `s` cut to at most `maxBytes` of UTF-8 without splitting a character. */
export function trimToUtf8Bytes(s: string, maxBytes: number): string {
  let out = '';
  let used = 0;
  for (const ch of s) {
    const n = Buffer.byteLength(ch);
    if (used + n > maxBytes) break;
    out += ch;
    used += n;
  }
  return out;
}

const NAME_PREFIX = /^(masjid|musala|mushola|musholla|surau|langgar) /i;

/**
 * The hotspot name a mosque gets until its owner chooses one: the name itself when it already
 * starts with Masjid, Musala, Mushola, Musholla, Surau or Langgar, else `Masjid <name>`; plus
 * ` – Info` only when all of it fits in 32 bytes, otherwise the base trimmed to 32 bytes.
 */
export function defaultSsid(mosqueName: string): string {
  const name = mosqueName.trim();
  const base = NAME_PREFIX.test(name) ? name : `Masjid ${name}`;
  const full = `${base} – Info`;
  return Buffer.byteLength(full) <= SSID_MAX_BYTES ? full : trimToUtf8Bytes(base, SSID_MAX_BYTES).trimEnd();
}

/** Stored settings (any part may be missing) + the mosque's name -> what a hub receives. */
export function resolveNetwork(mosqueName: string, stored: unknown): NetworkSettings {
  const n = stored && typeof stored === 'object' ? (stored as { ssid?: unknown; password?: unknown }) : {};
  const ssid = typeof n.ssid === 'string' && n.ssid !== '' && Buffer.byteLength(n.ssid) <= SSID_MAX_BYTES ? n.ssid : defaultSsid(mosqueName);
  const password = typeof n.password === 'string' && n.password !== '' ? n.password : null;
  return { ssid, password };
}
const DAY_MS = 24 * 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

const DEVICE_COLS =
  'id, mosque_id, role, screen_id, name, paired_at, last_heartbeat_at, last_version, software_version, health, revoked_at';
const MEDIA_COLS = 'id, mosque_id, kind, sha256, ext, bytes, name, place_id, place_en, credit, licence, in_rotation, sort, variant_of, duration_s';
const PAIRING_COLS = 'code, device_id, secret_hash, expires_at, claimed_mosque_id, claimed_at, token_once';

type PgError = { code?: string; message: string };

/** Never includes error `details`, which can echo row values. */
function dbError(op: string, e: PgError): Error {
  return new Error(`CloudDb.${op} failed (${e.code ?? 'unknown'}): ${e.message}`);
}

async function rows<T>(op: string, q: PromiseLike<{ data: unknown; error: PgError | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw dbError(op, error);
  return data as T;
}

export class SupabaseCloudDb implements CloudDb {
  constructor(private readonly sb: SupabaseClient) {}

  async loadMosqueContent(mosqueId: string, now: Date = new Date()): Promise<MosqueContent | null> {
    if (!isUuid(mosqueId)) return null;
    const sb = this.sb;
    const op = 'loadMosqueContent';
    const nowIso = now.toISOString();
    // A day back for events (the builder keeps those from 24 h ago); 7 days back for sermons
    // (the builder keeps the last 6 mosque-local days; one extra day covers any UTC offset).
    const eventsFrom = new Date(now.getTime() - DAY_MS).toISOString();
    const sermonsFrom = new Date(now.getTime() - 7 * DAY_MS).toISOString().slice(0, 10);
    const mosque = await rows<MosqueContent['mosque'] | null>(
      op,
      sb.from('mosques')
        .select('id, name, place, lat, lng, timezone, lang_primary, lang_secondary, theme_id, logo_media_id')
        .eq('id', mosqueId)
        .maybeSingle(),
    );
    if (!mosque) return null;
    const ownOrPlatform = `mosque_id.eq.${mosqueId},mosque_id.is.null`;
    const [settings, screens, sermons, classes, events, announcements, quotes, news, media, audio, theme, hidden] = await Promise.all([
      rows<MosqueContent['settings'] | null>(op, sb.from('mosque_settings').select('prayer, iqamah, jumuah, quiet').eq('mosque_id', mosqueId).maybeSingle()),
      rows<MosqueContent['screens']>(op, sb.from('screens').select('id, key, name_id, name_en').eq('mosque_id', mosqueId).order('created_at').order('key')),
      rows<MosqueContent['sermons']>(
        op,
        sb.from('sermons')
          .select('id, date, title_id, title_en, khatib, imam')
          .eq('mosque_id', mosqueId)
          .gte('date', sermonsFrom)
          .order('date')
          .order('id')
          .limit(CONTENT_LIMITS.sermons),
      ),
      rows<MosqueContent['classes']>(
        op,
        sb.from('classes').select('id, day, slot_id, slot_en, title_id, title_en, teacher, active').eq('mosque_id', mosqueId).order('day').order('created_at'),
      ),
      rows<MosqueContent['events']>(
        op,
        sb.from('events')
          .select('id, starts_at, title_id, title_en, place_id, place_en')
          .eq('mosque_id', mosqueId)
          .gte('starts_at', eventsFrom)
          .order('starts_at')
          .order('id')
          .limit(CONTENT_LIMITS.events),
      ),
      // Newest first so a cap keeps the newest; turned back to oldest first below.
      rows<MosqueContent['announcements']>(
        op,
        sb.from('announcements')
          .select('id, text_id, text_en, screen_keys, starts_at, ends_at')
          .eq('mosque_id', mosqueId)
          .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(CONTENT_LIMITS.announcements),
      ),
      rows<MosqueContent['quotes']>(
        op,
        sb.from('quotes')
          .select('id, mosque_id, kind, ar, text_id, text_en, ref_id, ref_en, active')
          .or(ownOrPlatform)
          .eq('active', true)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(CONTENT_LIMITS.quotes),
      ),
      rows<MosqueContent['news']>(
        op,
        sb.from('news')
          .select('id, text_id, text_en, publish_from, publish_until')
          .or(`publish_from.is.null,publish_from.lte.${nowIso}`)
          .or(`publish_until.is.null,publish_until.gt.${nowIso}`)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(CONTENT_LIMITS.news),
      ),
      rows<MosqueContent['media']>(
        op,
        sb.from('media')
          .select(MEDIA_COLS)
          .or(ownOrPlatform)
          // Recordings come with their audio items below (newest 200), not here.
          .neq('kind', 'audio')
          .order('sort')
          .order('created_at'),
      ),
      // Newest first so the cap keeps the newest; the builder sorts again.
      rows<Array<Omit<MosqueContent['audio'][number], 'media'> & { media: MosqueContent['media'][number] | null }>>(
        op,
        sb.from('audio_items')
          .select(`id, media_id, kind, title_id, title_en, speaker, date, created_at, media(${MEDIA_COLS})`)
          .eq('mosque_id', mosqueId)
          .order('date', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(CONTENT_LIMITS.audio),
      ),
      rows<{ id: string; data: unknown } | null>(op, sb.from('themes').select('id, data').eq('id', mosque.theme_id).maybeSingle()),
      rows<MosqueContent['hidden']>(op, sb.from('hidden_platform_items').select('item_type, item_id').eq('mosque_id', mosqueId)),
    ]);
    if (!settings) throw new Error(`CloudDb.${op}: mosque has no settings row`);
    return {
      mosque,
      settings,
      screens,
      sermons,
      classes,
      events,
      announcements: announcements.reverse(),
      quotes: quotes.reverse(),
      news: news.reverse(),
      media: media.map((m) => ({ ...m, bytes: Number(m.bytes) })),
      audio: audio.flatMap(({ media: m, ...a }) => (m ? [{ ...a, media: { ...m, bytes: Number(m.bytes) } }] : [])),
      theme: theme ?? { id: mosque.theme_id, data: null },
      hidden,
    };
  }

  async mosquePublicKey(mosqueId: string): Promise<string | null> {
    if (!isUuid(mosqueId)) return null;
    const r = await rows<{ public_key: string } | null>('mosquePublicKey', this.sb.from('mosques').select('public_key').eq('id', mosqueId).maybeSingle());
    return r?.public_key ?? null;
  }

  async mosqueNetwork(mosqueId: string): Promise<NetworkSettings> {
    const op = 'mosqueNetwork';
    const [m, n] = await Promise.all([
      rows<{ name: string } | null>(op, this.sb.from('mosques').select('name').eq('id', mosqueId).maybeSingle()),
      rows<{ network: unknown } | null>(op, this.sb.from('mosque_network').select('network').eq('mosque_id', mosqueId).maybeSingle()),
    ]);
    return resolveNetwork(m?.name ?? '', n?.network);
  }

  async nextVersion(mosqueId: string): Promise<number> {
    return rows<number>('nextVersion', this.sb.rpc('next_content_version', { p_mosque: mosqueId }));
  }

  async recordPublish(mosqueId: string, version: number, actor: string | null, media: PublishedMedia[], at: Date): Promise<number> {
    await rows(
      'recordPublish',
      this.sb
        .from('content_versions')
        .update({ version, published_at: at.toISOString(), published_by: actor, published_media: media })
        .eq('mosque_id', mosqueId)
        .lt('version', version),
    );
    await rows(
      'recordPublish',
      this.sb
        .from('content_versions')
        .update({ last_error: null, last_error_at: null })
        .eq('mosque_id', mosqueId)
        .or(`last_error_at.is.null,last_error_at.lte.${at.toISOString()}`),
    );
    const r = await rows<{ version: number }>('recordPublish', this.sb.from('content_versions').select('version').eq('mosque_id', mosqueId).single());
    return r.version;
  }

  async recordPublishError(mosqueId: string, message: string, at: Date): Promise<void> {
    await rows(
      'recordPublishError',
      this.sb.from('content_versions').update({ last_error: message, last_error_at: at.toISOString() }).eq('mosque_id', mosqueId),
    );
  }

  async publishedState(mosqueId: string): Promise<{ version: number; media: PublishedMedia[] } | null> {
    if (!isUuid(mosqueId)) return null;
    const r = await rows<{ version: number; published_media: PublishedMedia[] } | null>(
      'publishedState',
      this.sb.from('content_versions').select('version, published_media').eq('mosque_id', mosqueId).maybeSingle(),
    );
    return r ? { version: r.version, media: r.published_media } : null;
  }

  async screenIdByKey(mosqueId: string, key: string): Promise<string | null> {
    if (!isUuid(mosqueId)) return null;
    const r = await rows<{ id: string } | null>(
      'screenIdByKey',
      this.sb.from('screens').select('id').eq('mosque_id', mosqueId).eq('key', key).maybeSingle(),
    );
    return r?.id ?? null;
  }

  async deviceScreenKey(deviceId: string): Promise<string | null> {
    if (!isUuid(deviceId)) return null;
    const op = 'deviceScreenKey';
    const d = await rows<{ screen_id: string | null; mosque_id: string | null } | null>(
      op,
      this.sb.from('devices').select('screen_id, mosque_id').eq('id', deviceId).maybeSingle(),
    );
    if (!d?.screen_id || !d.mosque_id) return null;
    const s = await rows<{ key: string } | null>(
      op,
      this.sb.from('screens').select('key').eq('id', d.screen_id).eq('mosque_id', d.mosque_id).maybeSingle(),
    );
    return s?.key ?? null;
  }

  async createPairing(row: { code: string; secretHash: string; expiresAt: Date; softwareVersion: string; now: Date }) {
    const op = 'createPairing';
    // Housekeeping: hubs that never got paired (their codes long expired). Pairings cascade.
    await rows(
      op,
      this.sb.from('devices').delete().is('mosque_id', null).lt('created_at', new Date(row.now.getTime() - UNPAIRED_DEVICE_TTL_MS).toISOString()),
    );
    await rows(
      op,
      this.sb
        .from('pairings')
        .update({ token_once: null })
        .not('token_once', 'is', null)
        .lt('claimed_at', new Date(row.now.getTime() - TOKEN_HANDOVER_MS).toISOString()),
    );
    const device = await rows<{ id: string }>(
      op,
      this.sb.from('devices').insert({ role: 'hub', software_version: row.softwareVersion, created_at: row.now.toISOString() }).select('id').single(),
    );
    const { error } = await this.sb.from('pairings').insert({
      code: row.code,
      device_id: device.id,
      secret_hash: row.secretHash,
      expires_at: row.expiresAt.toISOString(),
      created_at: row.now.toISOString(),
    });
    if (error) {
      await this.sb.from('devices').delete().eq('id', device.id);
      if (error.code === '23505') return 'code_taken' as const;
      throw dbError(op, error);
    }
    return { deviceId: device.id };
  }

  async getPairingByDevice(deviceId: string): Promise<PairingRow | null> {
    if (!isUuid(deviceId)) return null;
    return rows<PairingRow | null>(
      'getPairingByDevice',
      this.sb.from('pairings').select(PAIRING_COLS).eq('device_id', deviceId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    );
  }

  async countPendingPairings(now: Date): Promise<number> {
    const { count, error } = await this.sb
      .from('pairings')
      .select('code', { count: 'exact', head: true })
      .is('claimed_at', null)
      .gt('expires_at', now.toISOString());
    if (error) throw dbError('countPendingPairings', error);
    return count ?? 0;
  }

  async claimPairing(
    code: string, mosqueId: string, screenId: string | null, tokenHash: string, tokenOnce: string, now: Date, actor: string | null = null,
  ): Promise<ClaimResult> {
    const r = await rows<{ result: string; device_id?: string }>(
      'claimPairing',
      this.sb.rpc('claim_pairing', {
        p_code: code,
        p_mosque: mosqueId,
        p_screen: screenId,
        p_token_hash: tokenHash,
        p_token_once: tokenOnce,
        p_now: now.toISOString(),
        p_actor: actor,
      }),
    );
    if (r.result === 'ok' && r.device_id) return { ok: true, deviceId: r.device_id };
    if (r.result === 'not_found' || r.result === 'expired' || r.result === 'already_claimed' || r.result === 'rate_limited') {
      return { ok: false, reason: r.result };
    }
    throw new Error(`CloudDb.claimPairing: unexpected result ${r.result}`);
  }

  async takeTokenOnce(deviceId: string): Promise<string | null> {
    if (!isUuid(deviceId)) return null;
    return (await rows<string | null>('takeTokenOnce', this.sb.rpc('take_pairing_token', { p_device: deviceId }))) ?? null;
  }

  async deviceByTokenHash(hash: string): Promise<DeviceRow | null> {
    if (!/^[0-9a-f]{64}$/.test(hash)) return null;
    return rows<DeviceRow | null>('deviceByTokenHash', this.sb.from('devices').select(DEVICE_COLS).eq('token_hash', hash).maybeSingle());
  }

  async updateDeviceSeen(id: string, patch: DeviceSeenPatch): Promise<void> {
    const { last_heartbeat_at, ...rest } = patch;
    await rows(
      'updateDeviceSeen',
      this.sb
        .from('devices')
        .update({ ...rest, ...(last_heartbeat_at ? { last_heartbeat_at: last_heartbeat_at.toISOString() } : {}) })
        .eq('id', id),
    );
  }

  async revokeDevice(id: string, mosqueId: string, now: Date): Promise<boolean> {
    if (!isUuid(id) || !isUuid(mosqueId)) return false;
    const op = 'revokeDevice';
    const hit = await rows<{ id: string }[]>(
      op,
      this.sb.from('devices').update({ revoked_at: now.toISOString(), token_hash: null }).eq('id', id).eq('mosque_id', mosqueId).is('revoked_at', null).select('id'),
    );
    if (hit.length > 0) return true;
    // Already revoked counts as done; a device of another mosque does not exist for this caller.
    const existing = await rows<{ id: string }[]>(op, this.sb.from('devices').select('id').eq('id', id).eq('mosque_id', mosqueId));
    return existing.length > 0;
  }
}

// ------------------------------------------------------------------------------ memory

type MemoryPublishRow = {
  version: number;
  allocated_version: number;
  published_at: string | null;
  published_by: string | null;
  last_error: string | null;
  last_error_at: string | null;
  published_media: PublishedMedia[];
};
type MemoryDevice = DeviceRow & { token_hash: string | null; created_at: string };
type MemoryPairing = PairingRow & { created_at: string };

const clone = <T>(v: T): T => structuredClone(v);

/**
 * In-memory CloudDb for tests, with the same semantics as SupabaseCloudDb (the shared contract
 * in test/cloud-db.contract.ts runs against both). Each method completes without awaiting, so
 * calls are atomic like the database's single statements.
 */
export class MemoryCloudDb implements CloudDb {
  readonly contents = new Map<string, MosqueContent>();
  readonly publicKeys = new Map<string, string>();
  readonly publishRows = new Map<string, MemoryPublishRow>();
  readonly devices = new Map<string, MemoryDevice>();
  readonly pairings = new Map<string, MemoryPairing>();
  /** Test setup: the stored hotspot settings per mosque (shape of mosque_network.network). */
  readonly networks = new Map<string, { ssid?: string; password?: string | null }>();
  readonly claimAttempts: { mosque_id: string; actor: string | null; at: string }[] = [];

  /** Test setup: a mosque with its content (screens included) and public key, never published. */
  addMosque(content: MosqueContent, publicKey: string): void {
    this.contents.set(content.mosque.id, content);
    this.publicKeys.set(content.mosque.id, publicKey);
    this.publishRows.set(content.mosque.id, {
      version: 0, allocated_version: 0, published_at: null, published_by: null, last_error: null, last_error_at: null, published_media: [],
    });
  }

  /** Everything, unfiltered: the builder applies the same windows (the Supabase reads are a subset). */
  async loadMosqueContent(mosqueId: string, _now?: Date) {
    const c = this.contents.get(mosqueId);
    return c ? clone(c) : null;
  }

  async mosquePublicKey(mosqueId: string) {
    return this.publicKeys.get(mosqueId) ?? null;
  }

  async mosqueNetwork(mosqueId: string): Promise<NetworkSettings> {
    return resolveNetwork(this.contents.get(mosqueId)?.mosque.name ?? '', this.networks.get(mosqueId));
  }

  private row(mosqueId: string): MemoryPublishRow {
    const r = this.publishRows.get(mosqueId);
    if (!r) throw new Error(`MemoryCloudDb: unknown mosque ${mosqueId}`);
    return r;
  }

  async nextVersion(mosqueId: string) {
    const r = this.row(mosqueId);
    r.allocated_version = Math.max(r.allocated_version, r.version) + 1;
    return r.allocated_version;
  }

  async recordPublish(mosqueId: string, version: number, actor: string | null, media: PublishedMedia[], at: Date) {
    const r = this.row(mosqueId);
    if (r.version < version) {
      Object.assign(r, { version, published_at: at.toISOString(), published_by: actor, published_media: clone(media) });
    }
    if (r.last_error_at === null || new Date(r.last_error_at).getTime() <= at.getTime()) {
      r.last_error = null;
      r.last_error_at = null;
    }
    return r.version;
  }

  async recordPublishError(mosqueId: string, message: string, at: Date) {
    const r = this.publishRows.get(mosqueId);
    if (r) Object.assign(r, { last_error: message, last_error_at: at.toISOString() });
  }

  async publishedState(mosqueId: string) {
    const r = this.publishRows.get(mosqueId);
    return r ? { version: r.version, media: clone(r.published_media) } : null;
  }

  async screenIdByKey(mosqueId: string, key: string) {
    return this.contents.get(mosqueId)?.screens.find((s) => s.key === key)?.id ?? null;
  }

  async deviceScreenKey(deviceId: string) {
    const d = this.devices.get(deviceId);
    if (!d?.screen_id || !d.mosque_id) return null;
    return this.contents.get(d.mosque_id)?.screens.find((s) => s.id === d.screen_id)?.key ?? null;
  }

  async createPairing(row: { code: string; secretHash: string; expiresAt: Date; softwareVersion: string; now: Date }) {
    const cutoff = row.now.getTime() - UNPAIRED_DEVICE_TTL_MS;
    for (const [id, d] of this.devices) {
      if (d.mosque_id === null && new Date(d.created_at).getTime() < cutoff) {
        this.devices.delete(id);
        for (const [code, p] of this.pairings) if (p.device_id === id) this.pairings.delete(code);
      }
    }
    const tokenCutoff = row.now.getTime() - TOKEN_HANDOVER_MS;
    for (const p of this.pairings.values()) {
      if (p.token_once !== null && p.claimed_at !== null && new Date(p.claimed_at).getTime() < tokenCutoff) p.token_once = null;
    }
    if (this.pairings.has(row.code)) return 'code_taken' as const;
    const id = randomUUID();
    const now = row.now.toISOString();
    this.devices.set(id, {
      id, mosque_id: null, role: 'hub', screen_id: null, name: '', token_hash: null, paired_at: null, last_heartbeat_at: null,
      last_version: null, software_version: row.softwareVersion, health: null, revoked_at: null, created_at: now,
    });
    this.pairings.set(row.code, {
      code: row.code, device_id: id, secret_hash: row.secretHash, expires_at: row.expiresAt.toISOString(),
      claimed_mosque_id: null, claimed_at: null, token_once: null, created_at: now,
    });
    return { deviceId: id };
  }

  async getPairingByDevice(deviceId: string) {
    const ps = [...this.pairings.values()].filter((p) => p.device_id === deviceId).sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (!ps[0]) return null;
    const { created_at: _, ...p } = ps[0];
    return clone(p);
  }

  async countPendingPairings(now: Date) {
    return [...this.pairings.values()].filter((p) => p.claimed_at === null && new Date(p.expires_at).getTime() > now.getTime()).length;
  }

  async claimPairing(
    code: string, mosqueId: string, screenId: string | null, tokenHash: string, tokenOnce: string, now: Date, actor: string | null = null,
  ): Promise<ClaimResult> {
    const content = this.contents.get(mosqueId);
    if (!content) throw new Error('MemoryCloudDb: unknown mosque');
    const t = now.getTime();
    const recent = this.claimAttempts.filter(
      (a) => a.mosque_id === mosqueId && new Date(a.at).getTime() > t - CLAIM_WINDOW_MS && new Date(a.at).getTime() <= t,
    );
    if (recent.length >= CLAIM_FAILURE_LIMIT) return { ok: false, reason: 'rate_limited' };
    const failed = (reason: 'not_found' | 'expired' | 'already_claimed'): ClaimResult => {
      this.claimAttempts.push({ mosque_id: mosqueId, actor, at: now.toISOString() });
      return { ok: false, reason };
    };
    const p = this.pairings.get(code);
    if (!p) return failed('not_found');
    if (p.claimed_at !== null) return failed('already_claimed');
    if (new Date(p.expires_at).getTime() <= t) return failed('expired');
    const d = this.devices.get(p.device_id);
    if (!d || d.mosque_id !== null || d.token_hash !== null || d.revoked_at !== null) return failed('already_claimed');
    // Like the (screen_id, mosque_id) foreign key: a device only goes on its own mosque's screen.
    if (screenId !== null && !content.screens.some((s) => s.id === screenId)) {
      throw new Error('MemoryCloudDb: screen does not belong to the mosque');
    }
    Object.assign(d, { mosque_id: mosqueId, screen_id: screenId, token_hash: tokenHash, paired_at: now.toISOString() });
    Object.assign(p, { claimed_mosque_id: mosqueId, claimed_at: now.toISOString(), token_once: tokenOnce });
    return { ok: true, deviceId: p.device_id };
  }

  async takeTokenOnce(deviceId: string) {
    for (const p of this.pairings.values()) {
      if (p.device_id === deviceId && p.token_once !== null) {
        const t = p.token_once;
        p.token_once = null;
        return t;
      }
    }
    return null;
  }

  async deviceByTokenHash(hash: string) {
    for (const d of this.devices.values()) {
      if (d.token_hash !== null && d.token_hash === hash) {
        const { token_hash: _t, created_at: _c, ...row } = d;
        return clone(row);
      }
    }
    return null;
  }

  async updateDeviceSeen(id: string, patch: DeviceSeenPatch) {
    const d = this.devices.get(id);
    if (!d) return;
    const { last_heartbeat_at, ...rest } = patch;
    Object.assign(d, clone(rest), last_heartbeat_at ? { last_heartbeat_at: last_heartbeat_at.toISOString() } : {});
  }

  async revokeDevice(id: string, mosqueId: string, now: Date) {
    const d = this.devices.get(id);
    if (!d || d.mosque_id !== mosqueId) return false;
    if (d.revoked_at === null) d.revoked_at = now.toISOString();
    d.token_hash = null;
    return true;
  }
}
