import { readFile, statfs } from 'node:fs/promises';
import type { ClockAssessment } from '@masjid/core';
import { isDeviceUnauthorized, type Credentials, type Logger, type Placement } from './credentials';

export type Health = {
  softwareVersion: string;
  /** Omitted when statfs fails. */
  freeDiskMB?: number;
  cpuTempC: number | null;
  /** Omitted (not null) when /proc is unavailable: the cloud schema only accepts a number. */
  memAvailableMB?: number;
  clock: ClockAssessment;
  lastSyncAt: string | null;
  lastVersion: number | null;
  /** Phones on the hotspot; null when unknown. Omitted when the hub does not count them. */
  phones?: number | null;
};

export async function freeDiskMB(dir: string): Promise<number> {
  const s = await statfs(dir);
  return Math.floor((Number(s.bavail) * Number(s.bsize)) / 1048576);
}

export async function readCpuTempC(path = '/sys/class/thermal/thermal_zone0/temp'): Promise<number | null> {
  try {
    const n = Number((await readFile(path, 'utf8')).trim());
    return Number.isFinite(n) ? Math.round(n / 100) / 10 : null;
  } catch {
    return null;
  }
}

export async function readMemAvailableMB(path = '/proc/meminfo'): Promise<number | undefined> {
  try {
    const m = /^MemAvailable:\s+(\d+)\s+kB/m.exec(await readFile(path, 'utf8'));
    return m ? Math.floor(Number(m[1]) / 1024) : undefined;
  } catch {
    return undefined;
  }
}

export type HeartbeatOptions = {
  cloudUrl: string;
  dataDir: string;
  softwareVersion: string;
  creds: () => Credentials | null;
  clock: () => ClockAssessment;
  lastSync: () => { at: Date | null; version: number | null };
  /** The device API refused the token (its own 401 body only, never a proxy's). */
  onUnauthorized: () => void;
  /** The device API accepted the token. */
  onAuthorized?: () => void;
  /** The version-file URL and screen from the answer (the caller saves changes). */
  onPlacement?: (p: Placement) => void | Promise<void>;
  /** The hotspot settings from the answer (unchecked; the caller validates and saves). */
  onNetwork?: (network: unknown) => void | Promise<void>;
  /** Number of phones on the hotspot, or null when it cannot be told. */
  phones?: () => Promise<number | null>;
  intervalMs: number;
  log?: Logger;
  fetch?: typeof fetch;
};

export class Heartbeat {
  private timer: NodeJS.Timeout | undefined;
  private readonly log: Logger;
  constructor(private readonly o: HeartbeatOptions) {
    this.log = o.log ?? console;
  }

  start(): void {
    if (this.timer) return;
    void this.beat();
    this.timer = setInterval(() => void this.beat(), this.o.intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async health(): Promise<Health> {
    const ls = this.o.lastSync();
    return {
      softwareVersion: this.o.softwareVersion,
      freeDiskMB: await freeDiskMB(this.o.dataDir).catch(() => undefined),
      cpuTempC: await readCpuTempC(),
      memAvailableMB: await readMemAvailableMB(),
      clock: this.o.clock(),
      lastSyncAt: ls.at?.toISOString() ?? null,
      lastVersion: ls.version,
      ...(this.o.phones ? { phones: await this.o.phones().catch(() => null) } : {}),
    };
  }

  /** Never throws. */
  async beat(): Promise<void> {
    const c = this.o.creds();
    if (!c) return;
    try {
      const res = await (this.o.fetch ?? fetch)(new URL('/api/device/heartbeat', this.o.cloudUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${c.token}` },
        body: JSON.stringify({ health: await this.health() }),
        signal: AbortSignal.timeout(15_000),
      });
      if (await isDeviceUnauthorized(res)) this.o.onUnauthorized();
      else if (!res.ok) this.log.warn(`heartbeat: cloud answered ${res.status}`);
      else {
        this.o.onAuthorized?.();
        const b = (await res.json().catch(() => null)) as (Placement & { network?: unknown }) | null;
        if (b && typeof b === 'object' && (b.versionUrl !== undefined || b.screenKey !== undefined)) {
          await this.o.onPlacement?.({ versionUrl: b.versionUrl, screenKey: b.screenKey });
        }
        if (b && typeof b === 'object' && b.network !== undefined) {
          try {
            await this.o.onNetwork?.(b.network);
          } catch (e) {
            this.log.warn(`could not save the hotspot settings: ${(e as Error).message}`);
          }
        }
      }
    } catch (e) {
      this.log.warn(`heartbeat failed (${(e as Error).name})`);
    }
  }
}
