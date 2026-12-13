import { describe, expect, it } from 'vitest';
import { hijriDate, isRamadan } from '../src/hijri';

const TZ = 'Asia/Jakarta';
// 2026-11-22 = 12 Jumada II 1448 (month 6) in Umm al-Qura.
// Confirmed independently: https://api.aladhan.com/v1/gToH/22-11-2026?calendarMethod=UAQ -> 12-06-1448
// 2027-02-15 = 8 Ramadan 1448 (month 9):
// https://api.aladhan.com/v1/gToH/15-02-2027?calendarMethod=UAQ -> 08-09-1448
describe('hijri', () => {
  it('2026-11-22 Jakarta matches Umm al-Qura', () => {
    const h = hijriDate(new Date('2026-11-22T05:00:00Z'), TZ, 0, 'en');
    expect([h.day, h.month, h.year]).toEqual([12, 6, 1448]);
  });
  it('offset +1 shifts the day', () => {
    const h = hijriDate(new Date('2026-11-22T05:00:00Z'), TZ, 1, 'en');
    expect([h.day, h.month, h.year]).toEqual([13, 6, 1448]);
    const p = hijriDate(new Date('2026-11-22T05:00:00Z'), TZ, -1, 'en');
    expect(p.day).toBe(11);
  });
  it('uses mosque-local date, not UTC date', () => {
    // 20:00 UTC on the 21st is 03:00 on the 22nd in Jakarta.
    const h = hijriDate(new Date('2026-11-21T20:00:00Z'), TZ, 0, 'en');
    expect(h.day).toBe(12);
  });
  it('isRamadan true on 2027-02-15 and false on 2026-11-22', () => {
    expect(isRamadan('2027-02-15', TZ, 0)).toBe(true);
    expect(isRamadan('2026-11-22', TZ, 0)).toBe(false);
  });
  it('isRamadan honours the offset', () => {
    expect(isRamadan('2027-02-14', TZ, 1)).toBe(true);
  });
  it('label in id contains "1448"', () => {
    const h = hijriDate(new Date('2026-11-22T05:00:00Z'), TZ, 0, 'id');
    expect(h.label).toContain('1448');
    expect(h.label).toContain('12');
  });
});
