import { clearCredentials, isHttpUrl, isScreenKey, loadCredentials, saveCredentials, type Credentials, type Logger, type Placement } from './credentials';

export type PairingView = {
  state: 'unpaired' | 'pending' | 'paired' | 'offline';
  code?: string;
  expiresAt?: string;
  /** When paired for a screen: its key. The TV page shows that screen unless its URL names one. */
  screen?: string;
};

type Pending = { deviceId: string; secret: string; code: string; expiresAt: string };

export type PairingOptions = {
  cloudUrl: string;
  dataDir: string;
  softwareVersion: string;
  log?: Logger;
  pollMs?: number;
  now?: () => Date;
  fetch?: typeof fetch;
};

const REQUEST_TIMEOUT_MS = 15_000;

/** Pairs the hub with the cloud: shows a code, polls until the dashboard claims it, stores the credentials. */
export class PairingClient {
  private creds: Credentials | null = null;
  private pending: Pending | null = null;
  private offline = false;
  private failures = 0;
  private retryAfterMs = 0;
  private timer: NodeJS.Timeout | undefined;
  private stopped = true;
  private busy: Promise<void> | null = null;
  private onPaired: (c: Credentials) => void = () => {};
  private readonly log: Logger;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly o: PairingOptions) {
    this.log = o.log ?? console;
    this.fetchFn = o.fetch ?? fetch;
    this.now = o.now ?? (() => new Date());
  }

  credentials(): Credentials | null {
    return this.creds;
  }

  view(): PairingView {
    if (this.creds) return this.creds.screenKey ? { state: 'paired', screen: this.creds.screenKey } : { state: 'paired' };
    // A code that is still valid stays on screen even if the last poll failed.
    if (this.pending && Date.parse(this.pending.expiresAt) > this.now().getTime()) {
      return { state: 'pending', code: this.pending.code, expiresAt: this.pending.expiresAt };
    }
    return this.offline ? { state: 'offline' } : { state: 'unpaired' };
  }

  /** Loads saved credentials; calls `onPaired` now or once pairing completes. */
  async start(onPaired: (c: Credentials) => void): Promise<void> {
    this.onPaired = onPaired;
    this.stopped = false;
    this.creds = await loadCredentials(this.o.dataDir);
    if (this.creds) {
      onPaired(this.creds);
      return;
    }
    this.schedule(0);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /**
   * The cloud's current version-file URL and screen for this hub (sync and heartbeat answers).
   * Saved to device.json when they differ, so a moved bucket or a changed screen needs no new
   * pairing. Values that do not look right are ignored.
   */
  async update(p: Placement): Promise<void> {
    const c = this.creds;
    if (!c) return;
    const next: Credentials = { ...c };
    if (isHttpUrl(p.versionUrl) && p.versionUrl !== c.versionUrl) next.versionUrl = p.versionUrl;
    if ((p.screenKey === null || isScreenKey(p.screenKey)) && p.screenKey !== (c.screenKey ?? null)) next.screenKey = p.screenKey;
    if (next.versionUrl === c.versionUrl && (next.screenKey ?? null) === (c.screenKey ?? null)) return;
    await saveCredentials(this.o.dataDir, next);
    if (this.creds?.deviceId === c.deviceId) this.creds = next;
    if (next.versionUrl !== c.versionUrl) this.log.info?.('pairing: the cloud gave a new version-file address, saved');
    if ((next.screenKey ?? null) !== (c.screenKey ?? null)) this.log.info?.(`pairing: this hub now shows screen ${next.screenKey ?? 'main'}`);
  }

  /** The cloud no longer knows this device (401): forget the credentials and pair again. */
  async reset(): Promise<void> {
    this.creds = null;
    this.pending = null;
    await clearCredentials(this.o.dataDir);
    if (!this.stopped) this.schedule(0);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.step().finally(() => {
        if (!this.creds) this.schedule(this.nextDelay());
      });
    }, ms);
  }

  /** Poll interval, backed off exponentially (up to 60 s) after failures; a Retry-After wins if longer. */
  nextDelay(): number {
    const base = this.o.pollMs ?? 5000;
    const backoff = this.failures === 0 ? base : Math.min(60_000, base * 2 ** Math.min(this.failures, 10));
    return Math.max(backoff, this.retryAfterMs);
  }

  private fail(): void {
    this.offline = true;
    this.failures++;
  }

  private async post(path: string, body: unknown): Promise<{ status: number; body: any }> {
    const res = await this.fetchFn(new URL(path, this.o.cloudUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const ra = Number(res.headers.get('retry-after'));
    this.retryAfterMs = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 600) * 1000 : 0;
    return { status: res.status, body: await res.json().catch(() => null) };
  }

  /** One pairing step (start a code, or poll the current one). Never throws. */
  step(): Promise<void> {
    this.busy ??= this.doStep().finally(() => (this.busy = null));
    return this.busy;
  }

  private async doStep(): Promise<void> {
    if (this.creds) return;
    try {
      if (this.pending && Date.parse(this.pending.expiresAt) <= this.now().getTime()) this.pending = null;
      if (!this.pending) {
        const r = await this.post('/api/device/pair/start', { softwareVersion: this.o.softwareVersion });
        if (r.status !== 200 || typeof r.body?.code !== 'string') {
          this.fail();
          this.log.warn(`pairing: start refused (${r.status})`);
          return;
        }
        this.offline = false;
        this.failures = 0;
        this.pending = { deviceId: r.body.deviceId, secret: r.body.pairingSecret, code: r.body.code, expiresAt: r.body.expiresAt };
        // Only the last two characters are logged, never the whole code.
        this.log.info?.(`pairing: code issued (…${this.pending.code.slice(-2)})`);
        return;
      }
      const r = await this.post('/api/device/pair/status', { deviceId: this.pending.deviceId, pairingSecret: this.pending.secret });
      if (r.status === 404) {
        this.offline = false;
        this.pending = null;
        return;
      }
      if (r.status !== 200) {
        this.fail();
        return;
      }
      this.offline = false;
      this.failures = 0;
      const b = r.body;
      if (b.state === 'expired') {
        this.pending = null;
        await this.doStep();
      } else if (b.state === 'paired') {
        if (typeof b.token !== 'string' || !b.mosqueId || !b.versionUrl) {
          this.log.warn('pairing: paired but the token was already taken, pairing again');
          this.pending = null;
          return;
        }
        const c: Credentials = {
          deviceId: this.pending.deviceId,
          token: b.token,
          mosqueId: b.mosqueId,
          versionUrl: b.versionUrl,
          screenKey: isScreenKey(b.screenKey) ? b.screenKey : null,
        };
        await saveCredentials(this.o.dataDir, c);
        this.creds = c;
        this.pending = null;
        clearTimeout(this.timer);
        this.onPaired(c);
      }
    } catch (e) {
      this.fail();
      this.retryAfterMs = 0;
      this.log.warn(`pairing: cloud unreachable (${(e as Error).name})`);
    }
  }
}
