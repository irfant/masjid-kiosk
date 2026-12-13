import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { open, readFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { assessClock, type ClockAssessment, type UntrustedReason } from '@masjid/core';

const run = promisify(execFile);

/**
 * `time` is the RTC's own reading, whole seconds as sysfs gives it; `at` is the system time
 * sampled around that read. Both null when the RTC is absent or unreadable.
 */
export type RtcReading = { present: boolean; readable: boolean; time: Date | null; at: Date | null };

export interface ClockProbe {
  ntpStatus(): Promise<{ synced: boolean }>;
  rtc(): Promise<RtcReading>;
}

/** Real probe for the Raspberry Pi; only exercised on the device. */
export class LinuxClockProbe implements ClockProbe {
  /** sysfs root is injectable for tests. The agent is non-root, so /dev/rtc0 and hwclock are not usable. */
  constructor(private readonly rtcDir = '/sys/class/rtc/rtc0') {}

  async ntpStatus(): Promise<{ synced: boolean }> {
    try {
      const { stdout } = await run('timedatectl', ['show', '-p', 'NTPSynchronized', '--value'], { timeout: 5000 });
      return { synced: stdout.trim() === 'yes' };
    } catch {
      return { synced: false };
    }
  }

  async rtc(): Promise<RtcReading> {
    if (!existsSync(this.rtcDir)) return { present: false, readable: false, time: null, at: null };
    try {
      // The kernel errors on read when the RTC lost power / its time is invalid.
      const before = Date.now();
      const text = await readFile(join(this.rtcDir, 'since_epoch'), 'utf8');
      const at = new Date((before + Date.now()) / 2);
      const secs = Number(text.trim());
      const ok = Number.isInteger(secs) && secs > 0;
      return ok
        ? { present: true, readable: true, time: new Date(secs * 1000), at }
        : { present: true, readable: false, time: null, at: null };
    } catch {
      return { present: true, readable: false, time: null, at: null };
    }
  }
}

/** Dev-only: pretends the clock is trusted so the TV can be checked on a Mac. */
export class DevTrustedProbe implements ClockProbe {
  async ntpStatus(): Promise<{ synced: boolean }> {
    return { synced: true };
  }
  async rtc(): Promise<RtcReading> {
    const now = new Date();
    return { present: true, readable: true, time: now, at: now };
  }
}

export function selectProbe(platform: string, env: Record<string, string | undefined>): ClockProbe {
  if (env.MASJID_DEV_CLOCK === '1' && platform !== 'linux' && env.NODE_ENV !== 'production') {
    return new DevTrustedProbe();
  }
  return new LinuxClockProbe();
}

type Logger = { warn(msg: string): void };
type State = {
  lastKnownGood: string | null;
  lastNtpSync: string | null;
  /** Sticky untrusted state (R22); cleared only by an NTP sync. */
  untrustedSince: string | null;
  untrustedReason: UntrustedReason | null;
};
const UNTRUSTED_REASONS: readonly string[] = ['rtc-missing', 'rtc-invalid', 'rtc-mismatch', 'time-went-back'];

const PERIOD_MS = 60_000;

export class ClockService {
  private timer: NodeJS.Timeout | undefined;
  private lastKnownGood: Date | null = null;
  private lastNtpSync: Date | null = null;
  private ntpSynced = false;
  private rtc = { present: false, readable: false };
  /** RTC minus system clock at the last probe; the RTC is assumed to tick at the same rate. */
  private rtcOffsetMs: number | null = null;
  private untrusted: { since: Date; reason: UntrustedReason } | null = null;
  private probed = false;
  private loaded = false;
  private first: Promise<void> = Promise.resolve();

  constructor(
    private readonly probe: ClockProbe,
    private readonly stateFile: string,
    private readonly clockNow: () => Date = () => new Date(),
    private readonly log: Logger = console,
  ) {}

  now(): Date {
    return this.clockNow();
  }

  start(): void {
    if (this.timer) return;
    this.first = this.tick();
    this.timer = setInterval(() => void this.tick(), PERIOD_MS);
  }

  /** Resolves when the first probe after start() has finished. */
  ready(): Promise<void> {
    return this.first;
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  assessment(): ClockAssessment {
    // Until the first probe answers, assume the worst (but latch nothing).
    if (!this.probed) return { state: 'untrusted', reason: 'rtc-missing' };
    const now = this.clockNow();
    return assessClock({
      now,
      ntpSynced: this.ntpSynced,
      lastNtpSync: this.lastNtpSync,
      rtcPresent: this.rtc.present,
      rtcReadable: this.rtc.readable,
      rtcTime: this.rtcOffsetMs === null ? null : new Date(now.getTime() + this.rtcOffsetMs),
      lastKnownGood: this.lastKnownGood,
      untrusted: this.untrusted,
    });
  }

  /** Probes the clock, updates state and persists it. Never throws. */
  async tick(): Promise<void> {
    try {
      this.loadState();
      const [ntp, rtc] = await Promise.all([this.probe.ntpStatus(), this.probe.rtc()]);
      const now = this.clockNow();
      this.ntpSynced = ntp.synced;
      this.rtc = { present: rtc.present, readable: rtc.readable };
      // Measured against the system time of the read itself, not of `now`: a slow timedatectl
      // must not look like drift. since_epoch truncates to whole seconds, so +500 ms centres it.
      this.rtcOffsetMs = rtc.time && rtc.at ? rtc.time.getTime() + 500 - rtc.at.getTime() : null;
      this.probed = true;
      if (ntp.synced) {
        // NTP is the only thing that clears a latched "not trusted" (R22).
        this.lastNtpSync = now;
        this.untrusted = null;
      }
      const a = this.assessment();
      if (a.state === 'untrusted') {
        // Latched only here, on a full probe, so a sub-second blip between probes cannot stick.
        this.untrusted ??= { since: now, reason: a.reason as UntrustedReason };
      } else {
        this.lastKnownGood = now;
      }
      await this.save();
    } catch (e) {
      this.log.warn(`clock tick failed: ${String(e)}`);
    }
  }

  private loadState(): void {
    if (this.loaded) return;
    this.loaded = true;
    let text: string;
    try {
      text = readFileSync(this.stateFile, 'utf8');
    } catch {
      return; // no state yet
    }
    try {
      const s = JSON.parse(text) as Partial<State>;
      const parse = (v: unknown): Date | null => {
        const d = typeof v === 'string' ? new Date(v) : null;
        return d && !Number.isNaN(d.getTime()) ? d : null;
      };
      this.lastKnownGood = parse(s.lastKnownGood);
      this.lastNtpSync = parse(s.lastNtpSync);
      const since = parse(s.untrustedSince);
      if (since) {
        const reason = UNTRUSTED_REASONS.includes(String(s.untrustedReason))
          ? (s.untrustedReason as UntrustedReason)
          : 'time-went-back';
        this.untrusted = { since, reason };
      }
    } catch {
      this.log.warn(`clock state file corrupt, starting empty: ${this.stateFile}`);
    }
  }

  private async save(): Promise<void> {
    const state: State = {
      lastKnownGood: this.lastKnownGood?.toISOString() ?? null,
      lastNtpSync: this.lastNtpSync?.toISOString() ?? null,
      untrustedSince: this.untrusted?.since.toISOString() ?? null,
      untrustedReason: this.untrusted?.reason ?? null,
    };
    const tmp = `${this.stateFile}.tmp`;
    const fh = await open(tmp, 'w');
    try {
      await fh.writeFile(JSON.stringify(state));
      await fh.sync();
    } finally {
      await fh.close();
    }
    await rename(tmp, this.stateFile);
    try {
      const dir = await open(dirname(this.stateFile), 'r');
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
    } catch {
      // directory fsync is not supported everywhere (EISDIR/EPERM on macOS); the file itself is synced
    }
  }
}
