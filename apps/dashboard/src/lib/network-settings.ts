import type { LocalText } from '@masjid/core';
import { lm } from '@/i18n/local';
import type { Issue } from './save-result';

// The mosque Wi-Fi (hotspot) settings as the Profil form edits them. Pure: the form and the save
// action share it. The same limits are enforced by the database and by the hub's helper.

export const SSID_MAX_BYTES = 32;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 63;

export type NetworkDraft = {
  /** '' = the default name (`defaultSsid`). */
  ssid: string;
  /** undefined = keep the saved password; '' = no password (open Wi-Fi); otherwise the new one. */
  password?: string;
};

/** What is stored, in the `mosque_network.network` shape. `ssid` is absent for the default name. */
export type NetworkValue = { ssid?: string; password?: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/; // C0, DEL and C1 controls
const PRINTABLE_ASCII = new RegExp(`^[\\x21-\\x7e][\\x20-\\x7e]{${PASSWORD_MIN - 2},${PASSWORD_MAX - 2}}[\\x21-\\x7e]$`);

/** The SSID in UTF-8 bytes, which is what the 32 limit counts. */
export const ssidBytes = (s: string) => new TextEncoder().encode(s).length;

export type NetworkParsed = { ok: true; ssid: string; password: string | null | undefined } | { ok: false; issues: Issue[] };

/**
 * Checks an (untrusted) draft: SSID empty or 1 to 32 UTF-8 bytes without control characters;
 * password omitted (keep), empty (open) or 8 to 63 printable ASCII characters with no leading or trailing space (quotes and backslashes are fine). `password` is
 * `null` for an open network, `undefined` when it should stay as saved.
 */
export function parseNetworkDraft(input: unknown): NetworkParsed {
  const d = isObj(input) ? input : {};
  const issues: Issue[] = [];
  const bad = (path: string, message: LocalText) => issues.push({ path, message });

  const ssid = typeof d.ssid === 'string' ? d.ssid.trim() : '';
  if (d.ssid !== undefined && typeof d.ssid !== 'string') bad('network.ssid', lm('profil.wifi.v.ssid'));
  else if (ssidBytes(ssid) > SSID_MAX_BYTES || CONTROL.test(ssid)) bad('network.ssid', lm('profil.wifi.v.ssid'));

  let password: string | null | undefined;
  if (d.password === undefined) password = undefined;
  else if (typeof d.password !== 'string' || (d.password !== '' && !PRINTABLE_ASCII.test(d.password))) bad('network.password', lm('profil.wifi.v.password'));
  else password = d.password === '' ? null : d.password;

  return issues.length > 0 ? { ok: false, issues } : { ok: true, ssid, password };
}
