import { hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Config = {
  dataDir: string;
  snapshotFile: string;
  stateFile: string;
  screenDir: string;
  port: number;
  /** Unset = cloud features off (Plan 1 behaviour). */
  cloudUrl?: string;
  syncIntervalS: number;
  heartbeatIntervalS: number;
  phoneDir: string;
  quranAudioDir: string;
  quranReciter: string;
  portalUrl: string;
  leasesFile: string;
  /** Host names that mean the hub itself (lowercase); the captive portal leaves them alone. */
  hubNames: string[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = resolve(env.MASJID_DATA_DIR ?? '/var/lib/masjid');
  const cloudUrl = env.MASJID_CLOUD_URL?.trim() || undefined;
  if (cloudUrl && env.MASJID_SNAPSHOT_FILE) {
    console.warn('MASJID_SNAPSHOT_FILE is ignored while MASJID_CLOUD_URL is set: synced content is <data>/current.json');
  }
  const portalUrl = env.MASJID_PORTAL_URL?.trim() || 'http://10.80.0.1/m/';
  return {
    dataDir,
    // Override lets dev point at fixtures/sample-snapshot.json without copying it.
    snapshotFile: resolve((!cloudUrl && env.MASJID_SNAPSHOT_FILE) || join(dataDir, 'current.json')),
    stateFile: resolve(env.MASJID_STATE_FILE ?? join(dataDir, 'clock-state.json')),
    screenDir: resolve(env.MASJID_SCREEN_DIR ?? fileURLToPath(new URL('../../screen/dist', import.meta.url))),
    port: Number(env.PORT) || 80,
    ...(cloudUrl ? { cloudUrl } : {}),
    syncIntervalS: Math.max(30, Number(env.MASJID_SYNC_INTERVAL_S) || 300),
    heartbeatIntervalS: Math.max(60, Number(env.MASJID_HEARTBEAT_INTERVAL_S) || 1800),
    phoneDir: resolve(env.MASJID_PHONE_DIR ?? '/opt/masjid/phone'),
    quranAudioDir: resolve(env.MASJID_QURAN_AUDIO_DIR ?? join(dataDir, 'quran-audio')),
    quranReciter: env.MASJID_QURAN_RECITER?.trim() || 'Alafasy_64kbps',
    portalUrl,
    leasesFile: env.MASJID_LEASES_FILE?.trim() || '/var/lib/misc/dnsmasq.leases',
    hubNames: hubNames(env.MASJID_HUB_NAMES, portalUrl),
  };
}

function hubNames(env: string | undefined, portalUrl: string): string[] {
  const listed = (env?.trim() ? env : 'masjid.local,10.80.0.1,localhost,127.0.0.1').split(',');
  const host = hostname().toLowerCase();
  // The portal's own host is always the hub, or the redirect would loop.
  const portal = (() => {
    try {
      return new URL(portalUrl).hostname;
    } catch {
      return '';
    }
  })();
  return [...new Set([...listed, host, `${host}.local`, portal].map((n) => n.trim().toLowerCase()).filter(Boolean))];
}
