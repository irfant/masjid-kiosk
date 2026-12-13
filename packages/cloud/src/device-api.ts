// Device API handlers. The dashboard's routes (Task 4) are thin wrappers: they parse the JSON
// body, read the device token from `Authorization: Bearer`, and return { status, body } as is.
// Inputs are untrusted JSON and are validated here.
//
// Error bodies are { error: <code> }:
//   400 invalid_request   malformed input (or an unknown screen key on claim)
//   401 unauthorized      unknown, missing or REVOKED device token. Revoked deliberately looks
//                         the same as unknown so a token holder learns nothing; the hub forgets its
//                         credentials and pairs again only on this exact body (twice in a row), never
//                         on a 401 from a proxy in between.
//
// Sync and heartbeat answers also carry `network` ({ssid, password|null}, the hotspot's settings;
// the password lives only in mosque_network and never in a snapshot).
//
// Every authenticated answer (sync, heartbeat) and the paired pairStatus also carry `versionUrl`
// (where the hub polls the version file) and `screenKey` (the screen the device is on, null =
// none chosen), so a moved bucket URL or a changed screen reaches hubs without pairing again.
//   404 not_found         unknown pairing / wrong pairing secret (indistinguishable), unknown
//                         code, device not in that mosque, nothing published yet
//   409 already_claimed   pairing code was already used
//   410 expired           pairing code is past its 15 minutes
//   429 rate_limited      10 failed claims for this mosque in the last 15 minutes (ruling P2-R4)
//   503 busy              MAX_PENDING_PAIRINGS codes are already waiting (pairStart flood guard;
//                         per-IP limits belong to the Task 4 routes)
//
// Secrets: the pairing secret and device token are only ever stored as sha256 hex; the plaintext
// token sits in pairings.token_once between claim and the hub's first status call. Nothing here
// logs, and no error message carries a token, secret or code.
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { isUuid, TOKEN_HANDOVER_MS } from './cloud-db';
import { snapshotKey, versionFileKey, type PublishDeps } from './publish';
import { hashToken, newPairingCode, newToken } from './tokens';
import type { DeviceHealth, DeviceRow } from './types';

export type DeviceApiDeps = PublishDeps;
export type ApiResult = { status: number; body: unknown };
export type ApiErrorCode =
  | 'invalid_request'
  | 'not_found'
  | 'expired'
  | 'already_claimed'
  | 'rate_limited'
  | 'unauthorized'
  | 'busy';

export const PAIRING_TTL_MS = 15 * 60 * 1000;
export const SIGNED_URL_TTL_S = 900;
/** pairStart refuses (503 busy) while this many codes are pending across all hubs. */
export const MAX_PENDING_PAIRINGS = 1000;
/** Versions are Postgres `integer`s. */
const PG_INT_MAX = 2147483647;

const ok = (body: unknown): ApiResult => ({ status: 200, body });
const fail = (status: number, error: ApiErrorCode): ApiResult => ({ status, body: { error } });
const invalid = () => fail(400, 'invalid_request');
const unauthorized = () => fail(401, 'unauthorized');

const uuid = z.string().refine(isUuid);
const secret = z.string().min(1).max(256);
/** Codes are shown in capitals; accept what people type (lower case, spaces, dashes). */
const pairingCode = z
  .string()
  .max(32)
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/));

const PairStartInput = z.object({ softwareVersion: z.string().min(1).max(64) });
const PairStatusInput = z.object({ deviceId: uuid, pairingSecret: secret });
const ClaimInput = z.object({
  code: pairingCode,
  mosqueId: uuid,
  screenKey: z.string().min(1).max(40).nullish(),
  actorUserId: uuid.nullish(),
});
const RevokeInput = z.object({ deviceId: uuid, mosqueId: uuid });
const AckInput = z.object({ version: z.number().int().min(0).max(PG_INT_MAX) });

export const DeviceHealthSchema = z.object({
  softwareVersion: z.string().min(1).max(64),
  freeDiskMB: z.number().finite().optional(),
  cpuTempC: z.number().finite().nullable().optional(),
  memAvailableMB: z.number().finite().optional(),
  clock: z.object({ state: z.enum(['trusted', 'unverified', 'untrusted']), reason: z.string().max(32) }).optional(),
  lastSyncAt: z.string().datetime({ offset: true }).nullable().optional(),
  lastVersion: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  phones: z.number().int().min(0).max(100000).nullable().optional(),
}) satisfies z.ZodType<DeviceHealth>;
const HeartbeatInput = z.object({ health: DeviceHealthSchema });

function hashesEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  return a.length === 32 && b.length === 32 && timingSafeEqual(a, b);
}

/** The paired, unrevoked device a token belongs to, or null. Looked up by the token's hash. */
async function authenticate(deps: DeviceApiDeps, input: unknown): Promise<(DeviceRow & { mosque_id: string }) | null> {
  const token = input && typeof input === 'object' ? (input as { token?: unknown }).token : undefined;
  if (typeof token !== 'string' || token.length === 0 || token.length > 256) return null;
  const d = await deps.db.deviceByTokenHash(hashToken(token));
  if (!d || d.revoked_at !== null || d.mosque_id === null) return null;
  return d as DeviceRow & { mosque_id: string };
}

/** A hub asks to be paired. Creates an unpaired device and a 6-character code valid for 15 minutes. */
export async function pairStart(deps: DeviceApiDeps, input: unknown): Promise<ApiResult> {
  const p = PairStartInput.safeParse(input);
  if (!p.success) return invalid();
  const now = deps.now();
  if ((await deps.db.countPendingPairings(now)) >= MAX_PENDING_PAIRINGS) return fail(503, 'busy');
  const expiresAt = new Date(now.getTime() + PAIRING_TTL_MS);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newPairingCode();
    const pairingSecret = newToken();
    const r = await deps.db.createPairing({ code, secretHash: hashToken(pairingSecret), expiresAt, softwareVersion: p.data.softwareVersion, now });
    if (r !== 'code_taken') return ok({ deviceId: r.deviceId, pairingSecret, code, expiresAt: expiresAt.toISOString() });
  }
  throw new Error('pairStart: no free pairing code after 5 attempts');
}

/**
 * A hub polls its pairing. The device token is in the response exactly once, on the first call
 * after the claim; later calls say only { state: 'paired' } (a hub that lost it pairs again).
 */
export async function pairStatus(deps: DeviceApiDeps, input: unknown): Promise<ApiResult> {
  const p = PairStatusInput.safeParse(input);
  if (!p.success) return invalid();
  const presented = hashToken(p.data.pairingSecret);
  const pairing = await deps.db.getPairingByDevice(p.data.deviceId);
  if (!pairing || !hashesEqual(presented, pairing.secret_hash)) return fail(404, 'not_found');

  if (pairing.claimed_at === null || pairing.claimed_mosque_id === null) {
    const expired = new Date(pairing.expires_at).getTime() <= deps.now().getTime();
    return ok({ state: expired ? 'expired' : 'pending' });
  }
  const mosqueId = pairing.claimed_mosque_id;
  const publicKey = await deps.db.mosquePublicKey(mosqueId);
  if (!publicKey) return fail(404, 'not_found');
  const token = await deps.db.takeTokenOnce(p.data.deviceId);
  // A token nobody collected within 15 minutes of the claim is discarded, not handed over.
  const late = deps.now().getTime() - new Date(pairing.claimed_at).getTime() > TOKEN_HANDOVER_MS;
  if (!token || late) return ok({ state: 'paired' });
  return ok({
    state: 'paired',
    token,
    mosqueId,
    versionUrl: deps.store.publicUrl(versionFileKey(publicKey)),
    screenKey: await deps.db.deviceScreenKey(p.data.deviceId),
  });
}

/** Where the device polls its version file and which screen it is on (sync and heartbeat answers). */
async function placement(deps: DeviceApiDeps, d: DeviceRow & { mosque_id: string }): Promise<{ versionUrl?: string; screenKey: string | null }> {
  const [publicKey, screenKey] = await Promise.all([deps.db.mosquePublicKey(d.mosque_id), deps.db.deviceScreenKey(d.id)]);
  return { ...(publicKey ? { versionUrl: deps.store.publicUrl(versionFileKey(publicKey)) } : {}), screenKey };
}

/**
 * The dashboard claims a code for a mosque and screen. The caller must already have checked
 * (through the user's RLS client) that `actorUserId` owns `mosqueId`.
 */
export async function claimPairing(deps: DeviceApiDeps, input: unknown): Promise<ApiResult> {
  const p = ClaimInput.safeParse(input);
  if (!p.success) return invalid();
  const { code, mosqueId, screenKey, actorUserId } = p.data;
  let screenId: string | null = null;
  if (screenKey) {
    screenId = await deps.db.screenIdByKey(mosqueId, screenKey);
    if (!screenId) return invalid();
  }
  const token = newToken();
  const r = await deps.db.claimPairing(code, mosqueId, screenId, hashToken(token), token, deps.now(), actorUserId ?? null);
  if (r.ok) return ok({ deviceId: r.deviceId });
  if (r.reason === 'expired') return fail(410, 'expired');
  if (r.reason === 'already_claimed') return fail(409, 'already_claimed');
  if (r.reason === 'rate_limited') return fail(429, 'rate_limited');
  return fail(404, 'not_found');
}

/** The current published snapshot and its media, as URLs signed for 900 s. */
export async function deviceSync(deps: DeviceApiDeps, input: unknown): Promise<ApiResult> {
  const d = await authenticate(deps, input);
  if (!d) return unauthorized();
  const state = await deps.db.publishedState(d.mosque_id);
  if (!state || state.version < 1) return fail(404, 'not_found');
  const { store, buckets } = deps;
  const [snapshotUrl, media, where, network] = await Promise.all([
    store.presignGet(buckets.private, snapshotKey(d.mosque_id, state.version), SIGNED_URL_TTL_S),
    Promise.all(
      state.media.map(async (m) => ({
        file: m.file,
        sha256: m.sha256,
        bytes: m.bytes,
        url: await store.presignGet(buckets.private, m.key ?? `media/${m.file}`, SIGNED_URL_TTL_S),
      })),
    ),
    placement(deps, d),
    deps.db.mosqueNetwork(d.mosque_id),
  ]);
  return ok({ version: state.version, snapshotUrl, media, ...where, network });
}

/** The hub reports the version it now shows. */
export async function deviceAck(deps: DeviceApiDeps, input: unknown): Promise<ApiResult> {
  const d = await authenticate(deps, input);
  if (!d) return unauthorized();
  const p = AckInput.safeParse(input);
  if (!p.success) return invalid();
  await deps.db.updateDeviceSeen(d.id, { last_version: p.data.version });
  return ok({ ok: true });
}

/** Stores the hub's health report and marks it seen now (online = heartbeat within 45 min). */
export async function deviceHeartbeat(deps: DeviceApiDeps, input: unknown): Promise<ApiResult> {
  const d = await authenticate(deps, input);
  if (!d) return unauthorized();
  const p = HeartbeatInput.safeParse(input);
  if (!p.success) return invalid();
  const health = p.data.health;
  await deps.db.updateDeviceSeen(d.id, {
    last_heartbeat_at: deps.now(),
    health,
    software_version: health.softwareVersion,
    ...(typeof health.lastVersion === 'number' ? { last_version: health.lastVersion } : {}),
  });
  const [where, network] = await Promise.all([placement(deps, d), deps.db.mosqueNetwork(d.mosque_id)]);
  return ok({ ok: true, ...where, network });
}

/**
 * Revokes a device of a mosque: its token stops working immediately (next call is 401). The
 * caller must already have checked that the user owns `mosqueId`.
 */
export async function revokeDevice(deps: DeviceApiDeps, input: unknown): Promise<ApiResult> {
  const p = RevokeInput.safeParse(input);
  if (!p.success) return invalid();
  const done = await deps.db.revokeDevice(p.data.deviceId, p.data.mosqueId, deps.now());
  return done ? ok({ ok: true }) : fail(404, 'not_found');
}
