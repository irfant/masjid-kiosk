import { existsSync, mkdirSync } from 'node:fs';
import { loadConfig } from './config';
import { ClockService, DevTrustedProbe, selectProbe } from './clock-service';
import { startCloud } from './cloud/agent';
import { readPhoneCount } from './leases';
import { buildServer } from './server';
import { SnapshotStore } from './snapshot-store';

const cfg = loadConfig();
mkdirSync(`${cfg.dataDir}/media`, { recursive: true });

// Logger is created by Fastify; build the app after the services but hand them app.log via a late-bound proxy.
const log = { warn: (m: string) => app.log.warn(m) };
const store = new SnapshotStore(cfg.dataDir, cfg.snapshotFile, log);
const probe = selectProbe(process.platform, process.env);
const clock = new ClockService(probe, cfg.stateFile, undefined, log);
const SOFTWARE_VERSION = process.env.MASJID_SOFTWARE_VERSION || '0.0.0';
const cloudCfg = cfg.cloudUrl ? { ...cfg, cloudUrl: cfg.cloudUrl } : null;
const cloud = cloudCfg
  ? startCloud({
      cfg: cloudCfg,
      softwareVersion: SOFTWARE_VERSION,
      local: () => {
        const s = store.current();
        return s ? { version: s.version, mosqueId: s.mosque.id } : null;
      },
      reloadSnapshot: () => void store.load(),
      clock: () => clock.assessment(),
      phones: () => readPhoneCount(cfg.leasesFile),
      log: { warn: (m) => app.log.warn(m), info: (m) => app.log.info(m) },
    })
  : null;
// The phone page is served (and the captive portal armed) only where it is installed.
if (existsSync(cfg.phoneDir)) mkdirSync(cfg.quranAudioDir, { recursive: true });
const phone = existsSync(cfg.phoneDir)
  ? { dir: cfg.phoneDir, quranAudioDir: cfg.quranAudioDir, reciter: cfg.quranReciter, portalUrl: cfg.portalUrl, names: new Set(cfg.hubNames) }
  : undefined;
const app = buildServer({ store, clock, screenDir: cfg.screenDir, ...(phone ? { phone } : {}), ...(cloud ? { pairing: cloud.pairing } : {}) });
if (probe instanceof DevTrustedProbe) {
  app.log.warn('MASJID_DEV_CLOCK active: clock is reported as trusted. DEVELOPMENT ONLY.');
}

// Arm the watcher before the initial load so no change is missed in between.
const stopWatch = store.watch(() => void store.load());
await store.load();

clock.start();
await Promise.race([clock.ready(), new Promise((r) => setTimeout(r, 6000).unref())]);

await app.listen({ port: cfg.port, host: '0.0.0.0' });

const memTimer = setInterval(() => {
  app.log.info({ rssMb: Math.round(process.memoryUsage().rss / 1048576) }, 'memory');
}, 10 * 60_000);

async function shutdown(): Promise<void> {
  clearInterval(memTimer);
  cloud?.stop();
  stopWatch();
  clock.stop();
  try {
    await app.close();
  } catch (e) {
    app.log.error(`shutdown: ${String(e)}`);
  }
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
