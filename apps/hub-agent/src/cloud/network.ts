import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFileAtomic } from './atomic';

export type Network = { ssid: string; password: string | null };

// C0, DEL and C1 controls: the same rule as the dashboard and masjid-net.
const noControl = (s: string) => !/[\u0000-\u001f\u007f-\u009f]/.test(s);

/** The hotspot settings as the device API sends them; null for anything hostapd could not take. */
export function parseNetwork(v: unknown): Network | null {
  if (v === null || typeof v !== 'object') return null;
  const { ssid, password } = v as { ssid?: unknown; password?: unknown };
  if (typeof ssid !== 'string' || !noControl(ssid)) return null;
  const bytes = Buffer.byteLength(ssid);
  if (bytes < 1 || bytes > 32) return null;
  if (password === null) return { ssid, password: null };
  if (typeof password !== 'string' || !/^[\x21-\x7e][\x20-\x7e]{6,61}[\x21-\x7e]$/.test(password)) return null;
  return { ssid, password };
}

/**
 * Writes <data>/network.json (mode 0600; the root helper watches it) only when the content changed.
 * Returns whether it did. The password is never logged.
 */
export async function writeNetworkSettings(dataDir: string, network: Network): Promise<boolean> {
  const path = join(dataDir, 'network.json');
  const text = `${JSON.stringify({ ssid: network.ssid, password: network.password })}\n`;
  const old = await readFile(path, 'utf8').catch(() => null);
  if (old === text) return false;
  await writeFileAtomic(path, text, 0o600);
  return true;
}
