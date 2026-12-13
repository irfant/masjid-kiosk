export type UntrustedReason = 'rtc-missing' | 'rtc-invalid' | 'rtc-mismatch' | 'time-went-back';

export type ClockInput = {
  now: Date;
  ntpSynced: boolean;
  lastNtpSync: Date | null;
  rtcPresent: boolean;
  rtcReadable: boolean;
  /** The RTC's reading carried forward to `now`; null when there is none to compare. */
  rtcTime: Date | null;
  lastKnownGood: Date | null;
  /**
   * Sticky "not trusted" state (ruling R22): once the clock has been found untrusted it
   * stays so, across restarts, until an NTP sync is observed.
   */
  untrusted?: { since: Date; reason: UntrustedReason } | null;
};

export type ClockAssessment = {
  state: 'trusted' | 'unverified' | 'untrusted';
  reason: 'ntp' | 'rtc' | 'ntp-stale' | UntrustedReason;
};

/** No real clock reading can be earlier than this software (M5 sanity floor). */
export const MIN_PLAUSIBLE_TIME = new Date('2026-11-01T00:00:00Z');
/** System clock and RTC further apart than this means one of them is wrong (R23). */
export const RTC_MISMATCH_MS = 5_000;

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_AFTER_MS = 30 * DAY_MS;
/** A jump of more than a year past the last known good time is not believable. */
const MAX_AHEAD_OF_LAST_GOOD_MS = 365 * DAY_MS;

function implausible(t: Date, lastKnownGood: Date | null): boolean {
  if (t.getTime() < MIN_PLAUSIBLE_TIME.getTime()) return true;
  return !!lastKnownGood && t.getTime() - lastKnownGood.getTime() > MAX_AHEAD_OF_LAST_GOOD_MS;
}

/**
 * Decide whether the device clock may be used to show prayer times.
 * Order: ntp → rtc-missing → rtc-invalid → rtc-mismatch → time-went-back → sticky → staleness.
 */
export function assessClock(i: ClockInput): ClockAssessment {
  if (i.ntpSynced) return { state: 'trusted', reason: 'ntp' };
  const untrusted = (reason: UntrustedReason): ClockAssessment => ({ state: 'untrusted', reason });
  if (!i.rtcPresent) return untrusted('rtc-missing');
  if (!i.rtcReadable) return untrusted('rtc-invalid');
  if (implausible(i.now, i.lastKnownGood) || (i.rtcTime && implausible(i.rtcTime, i.lastKnownGood))) {
    return untrusted('rtc-invalid');
  }
  if (i.rtcTime && Math.abs(i.now.getTime() - i.rtcTime.getTime()) > RTC_MISMATCH_MS) {
    return untrusted('rtc-mismatch');
  }
  if (i.lastKnownGood && i.now.getTime() < i.lastKnownGood.getTime()) return untrusted('time-went-back');
  if (i.untrusted) return untrusted(i.untrusted.reason);
  // Never synced counts as stale: the time has not been verified.
  if (!i.lastNtpSync || i.now.getTime() - i.lastNtpSync.getTime() > STALE_AFTER_MS) {
    return { state: 'unverified', reason: 'ntp-stale' };
  }
  return { state: 'trusted', reason: 'rtc' };
}
