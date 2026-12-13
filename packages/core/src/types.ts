export const PRAYER_KEYS = ['subuh', 'terbit', 'dzuhur', 'ashar', 'maghrib', 'isya'] as const;
export type PrayerKey = (typeof PRAYER_KEYS)[number];

export type Lang = 'id' | 'en';

export type LocalText = { id: string; en: string };
