import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFileAtomic } from './atomic';

export type Credentials = {
  deviceId: string;
  token: string;
  mosqueId: string;
  /** Where the version file is polled. The cloud may hand a new one in sync and heartbeat answers. */
  versionUrl: string;
  /** The screen this hub was paired for (`main`, `women`, ...); null or absent = none chosen (`main`). */
  screenKey?: string | null;
};

/** What the cloud tells a paired hub in sync and heartbeat answers (both optional, both checked). */
export type Placement = { versionUrl?: unknown; screenKey?: unknown };

export type Logger = { warn(msg: string): void; info?(msg: string): void };

/** Screen keys as the dashboard makes them (apps/dashboard/src/lib/screens/keys.ts). */
export const SCREEN_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const isScreenKey = (v: unknown): v is string => typeof v === 'string' && SCREEN_KEY.test(v);

/** An absolute http(s) URL, as the version-file URL must be. */
export function isHttpUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length === 0 || v.length > 2048) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const file = (dataDir: string) => join(dataDir, 'device.json');

export async function loadCredentials(dataDir: string): Promise<Credentials | null> {
  try {
    const c = JSON.parse(await readFile(file(dataDir), 'utf8')) as Partial<Credentials>;
    const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
    return str(c.deviceId) && str(c.token) && str(c.mosqueId) && str(c.versionUrl)
      ? { deviceId: c.deviceId, token: c.token, mosqueId: c.mosqueId, versionUrl: c.versionUrl, screenKey: isScreenKey(c.screenKey) ? c.screenKey : null }
      : null;
  } catch {
    return null;
  }
}

/** Mode 0600, written atomically. */
export async function saveCredentials(dataDir: string, c: Credentials): Promise<void> {
  await writeFileAtomic(file(dataDir), JSON.stringify(c), 0o600);
}

export async function clearCredentials(dataDir: string): Promise<void> {
  await unlink(file(dataDir)).catch(() => {});
}

/**
 * True only for the device API's own refusal of the token: status 401 with the JSON body
 * `{"error":"unauthorized"}`. A 401 from a proxy, a deployment-protection page or a captive
 * portal in between is not a revocation and must never make the hub forget its credentials.
 */
export async function isDeviceUnauthorized(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  try {
    const b = (await res.json()) as { error?: unknown } | null;
    return b !== null && typeof b === 'object' && b.error === 'unauthorized';
  } catch {
    return false;
  }
}
