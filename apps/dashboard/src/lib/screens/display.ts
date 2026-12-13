// Pure helpers for the Layar page's device table.
import { isOnline } from '@/lib/online';

export type ClockState = 'trusted' | 'unverified' | 'untrusted' | 'unknown';

/** The clock state the hub reported in its last heartbeat (devices.health.clock.state). */
export function clockStateOf(health: unknown): ClockState {
  const clock = health && typeof health === 'object' ? (health as { clock?: unknown }).clock : undefined;
  const state = clock && typeof clock === 'object' ? (clock as { state?: unknown }).state : undefined;
  return state === 'trusted' || state === 'unverified' || state === 'untrusted' ? state : 'unknown';
}

/** Whether a device shows the latest published version. */
export function versionStatus(last: number | null, published: number): 'current' | 'behind' | 'none' {
  if (last === null) return 'none';
  return last >= published ? 'current' : 'behind';
}

/**
 * The number of phones on the mosque Wi-Fi, from the latest heartbeat of the mosque's hub
 * (`devices.health.phones`), or null when no hub has reported one or that hub is offline (no
 * heartbeat within 45 minutes, the same rule as the device table). Only a count; the hub keeps
 * nothing about who the phones are.
 */
export function phonesOf(devices: readonly { role: string; last_heartbeat_at: string | null; health: unknown }[], now: Date): number | null {
  const hub = devices
    .filter((d) => d.role === 'hub' && d.last_heartbeat_at !== null)
    .sort((a, b) => Date.parse(b.last_heartbeat_at!) - Date.parse(a.last_heartbeat_at!))[0];
  if (!hub || !isOnline(hub, now)) return null;
  const phones = hub.health ? (hub.health as { phones?: unknown }).phones : undefined;
  return typeof phones === 'number' && Number.isSafeInteger(phones) && phones >= 0 ? phones : null;
}
