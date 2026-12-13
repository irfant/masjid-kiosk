import { describe, expect, it } from 'vitest';
import { assessClock, MIN_PLAUSIBLE_TIME, type ClockInput } from '../src/clock';

const now = new Date('2026-11-22T05:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const base: ClockInput = {
  now,
  ntpSynced: false,
  lastNtpSync: daysAgo(5),
  rtcPresent: true,
  rtcReadable: true,
  rtcTime: now,
  lastKnownGood: new Date(now.getTime() - 60_000),
  untrusted: null,
};

describe('assessClock', () => {
  it('ntp synced is trusted', () => {
    expect(assessClock({ ...base, ntpSynced: true })).toEqual({ state: 'trusted', reason: 'ntp' });
  });
  it('rtc missing without ntp is untrusted', () => {
    expect(assessClock({ ...base, rtcPresent: false })).toEqual({ state: 'untrusted', reason: 'rtc-missing' });
  });
  it('rtc unreadable is untrusted', () => {
    expect(assessClock({ ...base, rtcReadable: false })).toEqual({ state: 'untrusted', reason: 'rtc-invalid' });
  });
  it('time before last known good is untrusted', () => {
    const lastKnownGood = new Date(now.getTime() + 10 * 60_000);
    expect(assessClock({ ...base, lastKnownGood })).toEqual({ state: 'untrusted', reason: 'time-went-back' });
  });
  it('rtc fine and recent ntp is trusted', () => {
    expect(assessClock(base)).toEqual({ state: 'trusted', reason: 'rtc' });
  });
  it('31 days since ntp is unverified', () => {
    expect(assessClock({ ...base, lastNtpSync: daysAgo(31) })).toEqual({ state: 'unverified', reason: 'ntp-stale' });
  });
  it('exactly 30 days since ntp is still trusted', () => {
    expect(assessClock({ ...base, lastNtpSync: daysAgo(30) }).state).toBe('trusted');
  });
  it('never synced but rtc fine is unverified', () => {
    expect(assessClock({ ...base, lastNtpSync: null })).toEqual({ state: 'unverified', reason: 'ntp-stale' });
  });
  it('ntp wins over a missing rtc', () => {
    expect(assessClock({ ...base, ntpSynced: true, rtcPresent: false }).reason).toBe('ntp');
  });

  // C1 / R22: untrusted is sticky until NTP.
  it('stays untrusted once latched, even when the clock looks fine again', () => {
    const untrusted = { since: daysAgo(1), reason: 'time-went-back' as const };
    expect(assessClock({ ...base, untrusted })).toEqual({ state: 'untrusted', reason: 'time-went-back' });
  });
  it('ntp sync overrides a latched untrusted state', () => {
    const untrusted = { since: daysAgo(1), reason: 'rtc-mismatch' as const };
    expect(assessClock({ ...base, ntpSynced: true, untrusted })).toEqual({ state: 'trusted', reason: 'ntp' });
  });
  it('ntp sync overrides a last known good in the future', () => {
    const lastKnownGood = new Date(now.getTime() + 365 * 86_400_000);
    expect(assessClock({ ...base, ntpSynced: true, lastKnownGood })).toEqual({ state: 'trusted', reason: 'ntp' });
  });

  // C2 / R23: the RTC reading is compared with the system clock.
  it('rtc more than 5 s away from the system clock is a mismatch', () => {
    for (const d of [5_001, -5_001, 3_600_000]) {
      expect(assessClock({ ...base, rtcTime: new Date(now.getTime() + d) }), String(d)).toEqual({
        state: 'untrusted',
        reason: 'rtc-mismatch',
      });
    }
  });
  it('rtc within 5 s of the system clock is fine', () => {
    for (const d of [0, 1_000, -5_000, 5_000]) {
      expect(assessClock({ ...base, rtcTime: new Date(now.getTime() + d) }), String(d)).toEqual({
        state: 'trusted',
        reason: 'rtc',
      });
    }
  });
  it('ntp synced ignores an rtc mismatch', () => {
    expect(assessClock({ ...base, ntpSynced: true, rtcTime: daysAgo(3) })).toEqual({ state: 'trusted', reason: 'ntp' });
  });
  it('decision order: ntp, rtc-missing, rtc-invalid, rtc-mismatch, time-went-back, staleness', () => {
    const all: ClockInput = {
      ...base,
      rtcPresent: false,
      rtcReadable: false,
      rtcTime: daysAgo(2),
      lastKnownGood: new Date(now.getTime() + 60_000),
      lastNtpSync: null,
    };
    expect(assessClock({ ...all, ntpSynced: true }).reason).toBe('ntp');
    expect(assessClock(all).reason).toBe('rtc-missing');
    expect(assessClock({ ...all, rtcPresent: true }).reason).toBe('rtc-invalid');
    expect(assessClock({ ...all, rtcPresent: true, rtcReadable: true }).reason).toBe('rtc-mismatch');
    expect(assessClock({ ...all, rtcPresent: true, rtcReadable: true, rtcTime: now }).reason).toBe('time-went-back');
    expect(
      assessClock({ ...all, rtcPresent: true, rtcReadable: true, rtcTime: now, lastKnownGood: null }).reason,
    ).toBe('ntp-stale');
  });

  // M5: sanity floor and ceiling.
  it('a time before the minimum plausible time is invalid', () => {
    const early = new Date(MIN_PLAUSIBLE_TIME.getTime() - 1000);
    expect(assessClock({ ...base, now: early, rtcTime: early, lastKnownGood: null })).toEqual({
      state: 'untrusted',
      reason: 'rtc-invalid',
    });
    expect(MIN_PLAUSIBLE_TIME.toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });
  it('more than a year after the last known good time is invalid', () => {
    const lastKnownGood = new Date(now.getTime() - 366 * 86_400_000);
    expect(assessClock({ ...base, lastKnownGood, lastNtpSync: null })).toEqual({
      state: 'untrusted',
      reason: 'rtc-invalid',
    });
    const withinYear = new Date(now.getTime() - 364 * 86_400_000);
    expect(assessClock({ ...base, lastKnownGood: withinYear, lastNtpSync: null }).state).toBe('unverified');
  });
});
