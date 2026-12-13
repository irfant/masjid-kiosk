import { readFile } from 'node:fs/promises';

/** 10.80.0.0/22 as a [first, last] pair of 32-bit addresses. */
const FIRST = (10 << 24) | (80 << 16);
const LAST = FIRST + 1023;

function ipv4(s: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  if (o.some((n) => n > 255)) return null;
  return ((o[0]! << 24) | (o[1]! << 16) | (o[2]! << 8) | o[3]!) >>> 0;
}

/**
 * Phones on the hotspot: dnsmasq lease lines (`<expiry epoch> <mac> <ip> <name> <id>`) that have not
 * expired and whose address is in 10.80.0.0/22. Only the number leaves this function; addresses and
 * MACs are never kept. Screen players are not told apart until Plan 4.
 */
export function countPhones(leasesText: string, nowS: number): number {
  const seen = new Set<number>();
  for (const line of leasesText.split('\n')) {
    const [expiry, , ip] = line.trim().split(/\s+/);
    if (!expiry || !ip || !/^\d+$/.test(expiry) || Number(expiry) <= nowS) continue;
    const n = ipv4(ip);
    if (n !== null && n >= FIRST && n <= LAST) seen.add(n);
  }
  return seen.size;
}

/** null when the leases file cannot be read (no hotspot on this machine). */
export async function readPhoneCount(file: string, nowS = Math.floor(Date.now() / 1000)): Promise<number | null> {
  try {
    return countPhones(await readFile(file, 'utf8'), nowS);
  } catch {
    return null;
  }
}
