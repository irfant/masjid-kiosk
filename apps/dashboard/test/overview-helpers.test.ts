import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatTime, tzLabel } from '@/lib/format';
import { findNext } from '@/lib/next-prayer';
import { isOnline } from '@/lib/overview';
import { prayerInput, todayAndTomorrow } from '@/lib/prayer-times';

const mosque = { id: 'm', name: 'Masjid Al-Ikhlas', place: '', lat: -6.2441, lng: 106.7991, timezone: 'Asia/Jakarta' };
const settings = {
  prayer: { method: 'kemenag', adjustments: {}, overrides: [], hijriOffset: 0 },
  iqamah: {
    subuh: { mode: 'after', minutes: 10 }, dzuhur: { mode: 'after', minutes: 10 }, ashar: { mode: 'after', minutes: 10 },
    maghrib: { mode: 'after', minutes: 5 }, isya: { mode: 'after', minutes: 10 },
  },
  jumuah: { time: '12:00' },
};

describe('overview helpers', () => {
  it('computes six times for today and picks the next obligatory prayer', () => {
    const input = prayerInput(mosque, settings)!;
    const now = new Date('2026-11-23T08:00:00+07:00');
    const { today, tomorrow } = todayAndTomorrow(input, now);
    expect(today.date).toBe('2026-11-23');
    expect(today.rows.map((r) => r.key)).toEqual(['subuh', 'terbit', 'dzuhur', 'ashar', 'maghrib', 'isya']);
    expect(today.rows.find((r) => r.key === 'terbit')!.iqamah).toBeNull();
    // 08:00 is after Terbit; Terbit is never "next".
    expect(findNext(today, tomorrow, now.getTime())!.key).toBe('dzuhur');
    const late = new Date('2026-11-23T23:00:00+07:00').getTime();
    expect(findNext(today, tomorrow, late)).toMatchObject({ key: 'subuh', tomorrow: true });
  });

  it('returns null for invalid stored settings instead of throwing', () => {
    expect(prayerInput(mosque, { ...settings, jumuah: { time: '25:00' } })).toBeNull();
    expect(prayerInput(mosque, null)).toBeNull();
  });

  it('formats in the mosque time zone, Ahad for Sunday', () => {
    const d = new Date('2026-11-22T00:30:00Z'); // Sunday 07:30 WIB
    expect(formatTime(d, 'Asia/Jakarta')).toBe('07:30');
    expect(formatDate(d, 'Asia/Jakarta', 'id')).toBe('Ahad, 22 November 2026');
    expect(formatDate(d, 'Asia/Jakarta', 'en')).toBe('Sunday, 22 November 2026');
    expect(formatDateTime(d, 'Asia/Makassar', 'id')).toBe('Ahad, 22 November 2026 pukul 08:30 WITA');
    expect(tzLabel('Asia/Jayapura')).toBe('WIT');
  });

  it('online means a heartbeat within 45 minutes', () => {
    const now = new Date('2026-11-23T10:00:00Z');
    expect(isOnline({ last_heartbeat_at: '2026-11-23T09:15:00Z' }, now)).toBe(true);
    expect(isOnline({ last_heartbeat_at: '2026-11-23T09:14:59Z' }, now)).toBe(false);
    expect(isOnline({ last_heartbeat_at: null }, now)).toBe(false);
  });
});
