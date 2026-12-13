import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync } from 'node:fs';
import { ClockService, DevTrustedProbe, LinuxClockProbe, selectProbe } from '../src/clock-service';
import { fakeProbe, tempDir } from './helpers';

const silent = { warn: () => {} };
const readState = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
let svc: ClockService | undefined;
afterEach(() => {
  svc?.stop();
  svc = undefined;
  vi.useRealTimers();
});

describe('ClockService', () => {
  it('reports untrusted when rtc missing and ntp off', async () => {
    svc = new ClockService(fakeProbe({ present: false }), join(tempDir(), 's.json'), () => new Date('2026-11-22T10:00:00Z'), silent);
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'untrusted', reason: 'rtc-missing' });
  });

  it('persists last known good every minute', async () => {
    vi.useFakeTimers();
    const file = join(tempDir(), 's.json');
    let now = new Date('2026-11-22T10:00:00Z');
    svc = new ClockService(fakeProbe({ synced: true }), file, () => now, silent);
    svc.start();
    await vi.waitFor(() => expect(readState(file).lastKnownGood).toBe('2026-11-22T10:00:00.000Z'));
    now = new Date('2026-11-22T10:01:01Z');
    await vi.advanceTimersByTimeAsync(61_000);
    await vi.waitFor(() => expect(readState(file).lastKnownGood).toBe(now.toISOString()));
    expect(readState(file).lastNtpSync).toBe(now.toISOString());
  });

  it('time going back marks untrusted and does not advance last known good', async () => {
    const file = join(tempDir(), 's.json');
    writeFileSync(file, JSON.stringify({ lastKnownGood: '2026-11-22T10:00:00.000Z', lastNtpSync: '2026-11-22T09:00:00.000Z' }));
    svc = new ClockService(fakeProbe(), file, () => new Date('2026-11-22T09:50:00Z'), silent);
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'untrusted', reason: 'time-went-back' });
    expect(readState(file).lastKnownGood).toBe('2026-11-22T10:00:00.000Z');
  });

  it('treats a zero-length (power cut) state file as empty', async () => {
    const file = join(tempDir(), 's.json');
    writeFileSync(file, '');
    const warn = vi.fn();
    svc = new ClockService(fakeProbe(), file, () => new Date('2026-11-22T10:00:00Z'), { warn });
    await svc.tick();
    expect(warn).toHaveBeenCalled();
    expect(svc.assessment().state).toBe('unverified');
  });

  it('treats a corrupt state file as empty', async () => {
    const file = join(tempDir(), 's.json');
    writeFileSync(file, '{not json');
    const warn = vi.fn();
    svc = new ClockService(fakeProbe(), file, () => new Date('2026-11-22T10:00:00Z'), { warn });
    await svc.tick();
    expect(warn).toHaveBeenCalled();
    expect(svc.assessment().state).toBe('unverified');
    expect(readState(file).lastKnownGood).toBe('2026-11-22T10:00:00.000Z');
  });
});

describe('ClockService sticky untrusted (R22)', () => {
  const LKG = '2026-11-22T10:00:00.000Z';
  const seeded = () => {
    const file = join(tempDir(), 's.json');
    writeFileSync(file, JSON.stringify({ lastKnownGood: LKG, lastNtpSync: '2026-11-22T09:00:00.000Z' }));
    return file;
  };

  it('stays untrusted after the clock counts past last known good again', async () => {
    const file = seeded();
    let now = new Date('2026-11-22T09:50:00Z');
    svc = new ClockService(fakeProbe({ rtc: () => now }), file, () => now, silent);
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'untrusted', reason: 'time-went-back' });
    now = new Date('2026-11-22T10:05:00Z');
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'untrusted', reason: 'time-went-back' });
    expect(readState(file)).toMatchObject({
      lastKnownGood: LKG,
      untrustedSince: '2026-11-22T09:50:00.000Z',
      untrustedReason: 'time-went-back',
    });
  });

  it('survives an agent restart', async () => {
    const file = seeded();
    svc = new ClockService(fakeProbe(), file, () => new Date('2026-11-22T09:50:00Z'), silent);
    await svc.tick();
    svc.stop();
    const now = new Date('2026-11-22T11:00:00Z');
    svc = new ClockService(fakeProbe({ rtc: () => now }), file, () => now, silent);
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'untrusted', reason: 'time-went-back' });
  });

  it('an ntp sync clears it and records the sync', async () => {
    const file = seeded();
    let synced = false;
    let now = new Date('2026-11-22T09:50:00Z');
    const probe = {
      ntpStatus: async () => ({ synced }),
      rtc: async () => ({ present: true, readable: true, time: now, at: now }),
    };
    svc = new ClockService(probe, file, () => now, silent);
    await svc.tick();
    expect(svc.assessment().state).toBe('untrusted');
    synced = true;
    now = new Date('2026-11-22T10:30:00Z');
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'trusted', reason: 'ntp' });
    expect(readState(file)).toMatchObject({
      lastKnownGood: now.toISOString(),
      lastNtpSync: now.toISOString(),
      untrustedSince: null,
      untrustedReason: null,
    });
    // NTP lost again with the clock fine: trusted from the RTC, no longer latched.
    synced = false;
    now = new Date('2026-11-22T10:31:00Z');
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'trusted', reason: 'rtc' });
  });

  it('ntp sync overrides a last known good time in the future', async () => {
    const file = join(tempDir(), 's.json');
    writeFileSync(file, JSON.stringify({ lastKnownGood: '2027-06-01T00:00:00.000Z', lastNtpSync: null }));
    const now = new Date('2026-11-22T10:00:00Z');
    svc = new ClockService(fakeProbe({ synced: true }), file, () => now, silent);
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'trusted', reason: 'ntp' });
    expect(readState(file).lastKnownGood).toBe(now.toISOString());
  });

  it('nothing is latched before the first probe', async () => {
    const file = join(tempDir(), 's.json');
    const now = new Date('2026-11-22T10:00:00Z');
    svc = new ClockService(fakeProbe({ rtc: () => now }), file, () => now, silent);
    expect(svc.assessment().state).toBe('untrusted'); // not probed yet: assume the worst
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'unverified', reason: 'ntp-stale' });
  });
});

describe('ClockService rtc comparison (R23)', () => {
  it('rtc more than 5 s from the system clock is an rtc-mismatch, and sticky', async () => {
    const file = join(tempDir(), 's.json');
    let now = new Date('2026-11-22T10:00:00Z');
    let rtcAhead = 10_000;
    svc = new ClockService(
      fakeProbe({ rtc: () => new Date(now.getTime() + rtcAhead), clock: () => now }),
      file,
      () => now,
      silent,
    );
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'untrusted', reason: 'rtc-mismatch' });
    rtcAhead = 0;
    now = new Date('2026-11-22T10:01:00Z');
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'untrusted', reason: 'rtc-mismatch' });
  });

  it('rtc equal to the system clock is fine, also between probes', async () => {
    const file = join(tempDir(), 's.json');
    let now = new Date('2026-11-22T10:00:00Z');
    svc = new ClockService(
      fakeProbe({ rtc: () => new Date(now.getTime() + 1_000), clock: () => now }),
      file,
      () => now,
      silent,
    );
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'unverified', reason: 'ntp-stale' });
    now = new Date('2026-11-22T10:00:45Z'); // the rtc reading is carried forward with the clock
    expect(svc.assessment()).toEqual({ state: 'unverified', reason: 'ntp-stale' });
  });
});

describe('ClockService rtc offset timing (I-1)', () => {
  const seeded = () => {
    const file = join(tempDir(), 's.json');
    writeFileSync(file, JSON.stringify({ lastKnownGood: '2026-11-22T09:59:00.000Z', lastNtpSync: '2026-11-21T10:00:00.000Z' }));
    return file;
  };
  const floorSecond = (d: Date) => new Date(Math.floor(d.getTime() / 1000) * 1000);

  it('a slow timedatectl (5 s) does not count as rtc mismatch', async () => {
    let now = new Date('2026-11-22T10:00:00.300Z');
    const probe = {
      // timedatectl answers only after the clock has moved on 5 s (its timeout).
      ntpStatus: async () => {
        await new Promise((r) => setTimeout(r, 0));
        now = new Date(now.getTime() + 5_000);
        return { synced: false };
      },
      // sysfs answers at once; RTC and system agree.
      rtc: async () => ({ present: true, readable: true, time: floorSecond(now), at: now }),
    };
    svc = new ClockService(probe, seeded(), () => now, silent);
    await svc.tick();
    expect(now.toISOString()).toBe('2026-11-22T10:00:05.300Z');
    expect(svc.assessment()).toEqual({ state: 'trusted', reason: 'rtc' });
  });

  it('a real 6 s difference still latches rtc-mismatch', async () => {
    for (const d of [6_000, -6_000]) {
      const now = new Date('2026-11-22T10:00:00.300Z');
      svc = new ClockService(
        fakeProbe({ rtc: () => new Date(now.getTime() + d), clock: () => now }),
        seeded(),
        () => now,
        silent,
      );
      await svc.tick();
      expect(svc.assessment(), String(d)).toEqual({ state: 'untrusted', reason: 'rtc-mismatch' });
      svc.stop();
    }
  });

  it('whole-second truncation of since_epoch is compensated', async () => {
    // RTC and system agree; since_epoch reads 0.9 s behind.
    let now = new Date('2026-11-22T10:00:00.900Z');
    svc = new ClockService(fakeProbe({ rtc: () => now, clock: () => now }), seeded(), () => now, silent);
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'trusted', reason: 'rtc' });
    svc.stop();
    // RTC really 4.6 s behind (inside the 5 s limit); truncation alone would make it read 5.1 s.
    now = new Date('2026-11-22T10:00:00.100Z');
    svc = new ClockService(
      fakeProbe({ rtc: () => new Date(now.getTime() - 4_600), clock: () => now }),
      seeded(),
      () => now,
      silent,
    );
    await svc.tick();
    expect(svc.assessment()).toEqual({ state: 'trusted', reason: 'rtc' });
  });
});

describe('selectProbe', () => {
  it('never uses the dev probe on linux', () => {
    expect(selectProbe('linux', { MASJID_DEV_CLOCK: '1' })).toBeInstanceOf(LinuxClockProbe);
  });
  it('never uses the dev probe in production', () => {
    expect(selectProbe('darwin', { MASJID_DEV_CLOCK: '1', NODE_ENV: 'production' })).toBeInstanceOf(LinuxClockProbe);
  });
  it('needs the explicit flag', () => {
    expect(selectProbe('darwin', {})).toBeInstanceOf(LinuxClockProbe);
  });
  it('uses the dev probe on a dev machine with the flag', () => {
    expect(selectProbe('darwin', { MASJID_DEV_CLOCK: '1' })).toBeInstanceOf(DevTrustedProbe);
  });
});

describe('LinuxClockProbe rtc (sysfs)', () => {
  it('is absent when the sysfs dir is missing', async () => {
    expect(await new LinuxClockProbe(join(tempDir(), 'nope')).rtc()).toEqual({ present: false, readable: false, time: null, at: null });
  });
  it('is readable with a positive since_epoch and returns the rtc time', async () => {
    const d = tempDir();
    writeFileSync(join(d, 'since_epoch'), '1795359553\n');
    const before = Date.now();
    const r = await new LinuxClockProbe(d).rtc();
    const after = Date.now();
    expect(r).toMatchObject({ present: true, readable: true, time: new Date(1795359553 * 1000) });
    // `at` is the system time sampled around the sysfs read itself.
    expect(r.at!.getTime()).toBeGreaterThanOrEqual(before);
    expect(r.at!.getTime()).toBeLessThanOrEqual(after);
  });
  it('is present but not readable when since_epoch fails or is invalid', async () => {
    const d = tempDir();
    expect(await new LinuxClockProbe(d).rtc()).toEqual({ present: true, readable: false, time: null, at: null }); // missing file
    mkdirSync(join(d, 'sub'));
    writeFileSync(join(d, 'sub', 'since_epoch'), '0');
    expect(await new LinuxClockProbe(join(d, 'sub')).rtc()).toEqual({ present: true, readable: false, time: null, at: null });
    writeFileSync(join(d, 'since_epoch'), 'garbage');
    expect(await new LinuxClockProbe(d).rtc()).toEqual({ present: true, readable: false, time: null, at: null });
  });
});
