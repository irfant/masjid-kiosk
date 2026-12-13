import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, stat, statfs, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { parseSnapshot, type Snapshot } from '@masjid/core';
import { writeFileAtomic } from './atomic';
import { isDeviceUnauthorized, type Credentials, type Logger, type Placement } from './credentials';

export const DISK_MARGIN_BYTES = 100 * 1024 * 1024;
const API_TIMEOUT_MS = 30_000;
const MEDIA_TIMEOUT_MS = 30 * 60_000;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** Synced media are content-addressed: `<sha256>.<ext>`. Prune never touches any other name. */
const SYNCED_MEDIA = /^[0-9a-f]{64}\.[A-Za-z0-9]{1,10}$/;
/** After this many version-file failures in a row, the hub asks /api/device/sync directly. */
export const VERSION_FAILURES_BEFORE_DIRECT = 3;

type MediaEntry = { file: string; sha256: string; bytes: number; url: string };

export type SyncOptions = {
  cloudUrl: string;
  dataDir: string;
  creds: () => Credentials | null;
  /** The snapshot the TV shows now (SnapshotStore); only counts when it belongs to the paired mosque. */
  local: () => { version: number; mosqueId: string } | null;
  /** The device API refused the token (its own 401 body only, never a proxy's). */
  onUnauthorized: () => void;
  /** The device API accepted the token (resets the caller's 401 count). */
  onAuthorized?: () => void;
  /** The version-file URL and screen from a sync answer (the caller saves changes). */
  onPlacement?: (p: Placement) => void | Promise<void>;
  /** The hotspot settings from a sync answer (unchecked; the caller validates and saves). */
  onNetwork?: (network: unknown) => void | Promise<void>;
  onSwapped?: () => void;
  intervalMs: number;
  log?: Logger;
  fetch?: typeof fetch;
  freeBytes?: (dir: string) => Promise<number>;
  now?: () => number;
};

/** A sync plan older than this is asked for again before the snapshot is fetched (signed URLs last 900 s). */
const PLAN_MAX_AGE_MS = 10 * 60_000;

type SyncState = { deviceId: string; version: number; acked: boolean; pruned: boolean };
type Plan = { version: number; snapshotUrl: string; media: MediaEntry[]; versionUrl?: unknown; screenKey?: unknown; network?: unknown };

/** Node's fetch types lack `cache`; the header covers any intermediary. */
const NO_STORE = { cache: 'no-store', headers: { 'cache-control': 'no-cache' } } as RequestInit;

class Unauthorized extends Error {}

async function defaultFreeBytes(dir: string): Promise<number> {
  const s = await statfs(dir);
  return Number(s.bavail) * Number(s.bsize);
}

/** Every media file a snapshot points at: photos and videos, their phone copies, the recordings and the logo. */
function mediaFilesOf(s: Snapshot): string[] {
  return [
    ...s.content.photos.flatMap((p) => (p.phone ? [p.file, p.phone] : [p.file])),
    ...(s.content.audio ?? []).map((a) => a.file), // absent in a snapshot older than the phone page
    ...(s.mosque.logo ? [s.mosque.logo] : []),
  ];
}

const sizeOf = (p: string) => stat(p).then((s) => s.size, () => -1);

export class SyncWorker {
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private synced: { deviceId: string; version: number } | null = null;
  private lastSyncAt: Date | null = null;
  /** Version-file failures in a row (wrong URL, bucket moved, storage down). */
  private versionFailures = 0;
  private readonly log: Logger;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly o: SyncOptions) {
    this.log = o.log ?? console;
    this.fetchFn = o.fetch ?? fetch;
  }

  /** What the heartbeat reports. */
  status(): { at: Date | null; version: number | null } {
    return { at: this.lastSyncAt, version: this.version() };
  }

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  /** The version shown for the current credentials; content of another mosque or device does not count. */
  private version(): number | null {
    const c = this.o.creds();
    if (!c) return null;
    const l = this.o.local();
    const a = l && l.mosqueId === c.mosqueId ? l.version : null;
    const b = this.synced && this.synced.deviceId === c.deviceId ? this.synced.version : null;
    return a === null ? b : b === null ? a : Math.max(a, b);
  }

  start(): void {
    if (this.timer) return;
    void this.run();
    this.timer = setInterval(() => void this.run(), this.o.intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One sync. A sync already running makes this a no-op. Never throws. */
  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.sync();
    } catch (e) {
      if (e instanceof Unauthorized) this.o.onUnauthorized();
      else this.log.warn(`sync failed, keeping current content: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private get(url: string, init: RequestInit = {}, timeout = API_TIMEOUT_MS): Promise<Response> {
    return this.fetchFn(url, { ...init, signal: AbortSignal.timeout(timeout) });
  }

  private async requestPlan(c: Credentials): Promise<Plan> {
    const sres = await this.get(new URL('/api/device/sync', this.o.cloudUrl).href, {
      method: 'POST',
      headers: { authorization: `Bearer ${c.token}` },
    });
    if (await isDeviceUnauthorized(sres)) throw new Unauthorized();
    if (!sres.ok) throw new Error(`sync answered ${sres.status}`);
    const plan = (await sres.json()) as Plan;
    this.o.onAuthorized?.();
    if (plan.versionUrl !== undefined || plan.screenKey !== undefined) {
      try {
        await this.o.onPlacement?.({ versionUrl: plan.versionUrl, screenKey: plan.screenKey });
      } catch (e) {
        this.log.warn(`could not save the new pairing details: ${(e as Error).message}`);
      }
    }
    if (plan.network !== undefined) {
      try {
        await this.o.onNetwork?.(plan.network);
      } catch (e) {
        this.log.warn(`could not save the hotspot settings: ${(e as Error).message}`);
      }
    }
    return plan;
  }

  /** The published version from the public version file. Throws on any failure. */
  private async readVersionFile(c: Credentials): Promise<number> {
    const vres = await this.get(c.versionUrl, NO_STORE);
    if (!vres.ok) throw new Error(`version file answered ${vres.status}`);
    const remote = ((await vres.json()) as { version?: unknown }).version;
    if (typeof remote !== 'number' || !Number.isInteger(remote)) throw new Error('version file is malformed');
    return remote;
  }

  private async sync(): Promise<void> {
    const c = this.o.creds();
    if (!c) return;
    await this.finishPending(c);
    const local = this.version();
    let direct = false;
    try {
      const remote = await this.readVersionFile(c);
      this.versionFailures = 0;
      if (local !== null && remote <= local) {
        this.lastSyncAt = new Date(this.now());
        return;
      }
    } catch (e) {
      // The version file's URL was fixed at pairing; if it stays unreachable (wrong base URL, a
      // moved bucket), ask the device API itself, whose answer also carries the current URL.
      this.versionFailures++;
      if (this.versionFailures < VERSION_FAILURES_BEFORE_DIRECT) throw e;
      this.log.warn(`${(e as Error).message} (${this.versionFailures} times in a row); asking the cloud directly`);
      direct = true;
    }

    let plan = await this.requestPlan(c);
    if (direct) this.versionFailures = 0;
    let planAt = this.now();
    if (local !== null && plan.version <= local) {
      this.lastSyncAt = new Date(this.now());
      return;
    }

    const mediaDir = join(this.o.dataDir, 'media');
    await mkdir(mediaDir, { recursive: true });
    for (const m of plan.media) {
      if (!SAFE_NAME.test(m.file) || m.file.endsWith('.part')) throw new Error('unsafe media file name');
    }
    await this.checkDisk(mediaDir, plan.media);
    for (const m of plan.media) await this.fetchMedia(mediaDir, m);

    if (this.now() - planAt > PLAN_MAX_AGE_MS) {
      // The signed snapshot URL may have expired while the media downloaded.
      const fresh = await this.requestPlan(c);
      if (fresh.version !== plan.version) throw new Error('a newer version was published during the download, retrying next sync');
      plan = fresh;
      planAt = this.now();
    }

    // Every media file is present and verified: now the snapshot.
    const snapRes = await this.get(plan.snapshotUrl, NO_STORE);
    if (!snapRes.ok) throw new Error(`snapshot download answered ${snapRes.status}`);
    const snapshot = parseSnapshot(JSON.parse(await snapRes.text()));
    if (snapshot.version !== plan.version) throw new Error('snapshot version does not match the sync plan');
    if (snapshot.mosque.id !== c.mosqueId) throw new Error('snapshot belongs to another mosque');
    const files = new Set(plan.media.map((m) => m.file));
    for (const f of mediaFilesOf(snapshot)) {
      if (!files.has(f)) throw new Error('snapshot references media the cloud did not list');
    }
    // Recorded first, so a crash between the swap and the ack still gets acked and pruned later.
    await this.saveState({ deviceId: c.deviceId, version: snapshot.version, acked: false, pruned: false });
    await writeFileAtomic(join(this.o.dataDir, 'current.json'), JSON.stringify(snapshot));
    this.synced = { deviceId: c.deviceId, version: snapshot.version };
    this.lastSyncAt = new Date(this.now());
    this.o.onSwapped?.();
    this.log.info?.(`sync: now showing version ${snapshot.version}`);
    await this.finishPending(c);
  }

  private statePath(): string {
    return join(this.o.dataDir, 'sync-state.json');
  }

  private async loadState(): Promise<SyncState | null> {
    try {
      const st = JSON.parse(await readFile(this.statePath(), 'utf8')) as Partial<SyncState>;
      return typeof st.deviceId === 'string' && typeof st.version === 'number'
        ? { deviceId: st.deviceId, version: st.version, acked: st.acked === true, pruned: st.pruned === true }
        : null;
    } catch {
      return null;
    }
  }

  private saveState(st: SyncState): Promise<void> {
    return writeFileAtomic(this.statePath(), JSON.stringify(st), 0o600);
  }

  /** Acks and prunes for the snapshot now on disk, if that has not been done yet (also after a crash or a failed ack). */
  private async finishPending(c: Credentials): Promise<void> {
    const st = await this.loadState();
    if (!st || st.deviceId !== c.deviceId || (st.acked && st.pruned)) return;
    let snapshot: Snapshot;
    try {
      snapshot = parseSnapshot(JSON.parse(await readFile(join(this.o.dataDir, 'current.json'), 'utf8')));
    } catch {
      return;
    }
    if (snapshot.version !== st.version || snapshot.mosque.id !== c.mosqueId) return;
    if (!st.acked) {
      const res = await this.get(new URL('/api/device/ack', this.o.cloudUrl).href, {
        method: 'POST',
        headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ version: st.version }),
      }).catch((e: Error) => {
        this.log.warn(`ack failed, will retry: ${e.message}`);
        return null;
      });
      if (res && (await isDeviceUnauthorized(res))) throw new Unauthorized();
      if (res?.ok) {
        this.o.onAuthorized?.();
        st.acked = true;
        await this.saveState(st);
      } else if (res) {
        this.log.warn(`ack answered ${res.status}, will retry`);
      }
    }
    if (!st.pruned) {
      await this.prune(join(this.o.dataDir, 'media'), new Set(mediaFilesOf(snapshot)));
      st.pruned = true;
      await this.saveState(st);
    }
  }

  private async checkDisk(mediaDir: string, media: MediaEntry[]): Promise<void> {
    let missing = 0;
    for (const m of media) {
      if ((await sizeOf(join(mediaDir, m.file))) === m.bytes) continue;
      missing += m.bytes - Math.max(0, Math.min(await sizeOf(join(mediaDir, `${m.file}.part`)), m.bytes));
    }
    if (missing === 0) return;
    const free = await (this.o.freeBytes ?? defaultFreeBytes)(mediaDir);
    if (missing + DISK_MARGIN_BYTES > free) {
      throw new Error(`not enough disk space (need ${Math.ceil(missing / 1048576)} MB plus margin), keeping old content`);
    }
  }

  /** Downloads into `<file>.part` (resuming with Range), verifies bytes and sha256, then renames. */
  private async fetchMedia(dir: string, m: MediaEntry): Promise<void> {
    const final = join(dir, m.file);
    if ((await sizeOf(final)) === m.bytes) return; // content-addressed and verified before it was renamed
    const part = `${final}.part`;
    let have = await sizeOf(part);
    if (have > m.bytes) {
      await unlink(part).catch(() => {});
      have = -1;
    }
    let hash = createHash('sha256');
    let written = 0;
    if (have > 0) {
      const fh = await open(part, 'r');
      try {
        for await (const chunk of fh.createReadStream()) hash.update(chunk as Buffer);
      } finally {
        await fh.close();
      }
      written = have;
    }

    if (written < m.bytes) {
      const res = await this.get(m.url, written > 0 ? { headers: { range: `bytes=${written}-` } } : {}, MEDIA_TIMEOUT_MS);
      if (res.status === 416) {
        await unlink(part).catch(() => {});
        throw new Error(`media ${m.file}: range rejected, restarting next sync`);
      }
      if (res.status !== 200 && res.status !== 206) throw new Error(`media ${m.file}: download answered ${res.status}`);
      if (res.status === 200 && written > 0) {
        // The server ignored Range and sends everything: start the file again.
        hash = createHash('sha256');
        written = 0;
      }
      if (!res.body) throw new Error(`media ${m.file}: empty response`);
      const fh = await open(part, res.status === 200 ? 'w' : 'a');
      try {
        for await (const chunk of Readable.fromWeb(res.body as never)) {
          const buf = chunk as Buffer;
          written += buf.length;
          if (written > m.bytes) break;
          hash.update(buf);
          await fh.write(buf);
        }
        await fh.sync();
      } finally {
        await fh.close();
      }
    }

    if (written !== m.bytes || hash.digest('hex') !== m.sha256.toLowerCase()) {
      await unlink(part).catch(() => {});
      throw new Error(`media ${m.file}: size or sha256 mismatch, discarded`);
    }
    await rename(part, final);
  }

  /**
   * Deletes synced media (`<sha256>.<ext>` and their `.part`) that the snapshot no longer uses.
   * Any other file is left alone, so a data directory that also holds hand-placed files (the dev
   * fixtures, a USB import) never loses them.
   */
  private async prune(dir: string, keep: Set<string>): Promise<void> {
    for (const name of await readdir(dir)) {
      const base = name.endsWith('.part') ? name.slice(0, -5) : name;
      if (!SYNCED_MEDIA.test(base) || keep.has(base)) continue;
      await unlink(join(dir, name)).catch(() => {});
    }
  }
}
