import type { Lang, LocalText, PrayerKey } from '@masjid/core';

/** Fixed TV copy. Each pair is rendered exactly as written. */
export const STR = {
  next: { id: 'Sholat berikutnya', en: 'Next prayer' },
  untilIqamah: { id: 'Menuju iqamah', en: 'Until iqamah' },
  adhan: { id: 'Adzan', en: 'Adhan' },
  iqamah: { id: 'Iqamah', en: 'Iqamah' },
  quietTitle: { id: 'Sholat berjamaah sedang berlangsung', en: 'Congregational prayer in progress' },
  quietSubtitle: { id: 'Mohon nonaktifkan ponsel Anda', en: 'Please silence your phone' },
  clockNotSet: { id: 'Jam belum disetel', en: 'Clock not set' },
  clockUnverified: { id: 'Jam belum diverifikasi', en: 'Clock not verified' },
  setupTitle: { id: 'Belum ada konten', en: 'No content yet' },
  setupBody: { id: 'Hubungkan perangkat ini ke dashboard masjid.', en: 'Connect this device to the mosque dashboard.' },
  pairingCode: { id: 'Kode pemasangan', en: 'Pairing code' },
  pairingHint: {
    id: 'Masukkan kode ini di dashboard: Layar → Pasang layar baru',
    en: 'Enter this code in the dashboard: Screens → Pair a new screen',
  },
  friday: { id: 'Khutbah Jumat', en: 'Friday sermon' },
  khatib: { id: 'Khatib', en: 'Khatib' },
  imam: { id: 'Imam', en: 'Imam' },
  agenda: { id: 'Agenda masjid', en: 'Mosque events' },
  news: { id: 'Berita', en: 'News' },
  announcement: { id: 'Pengumuman', en: 'Announcement' },
  verse: { id: 'Ayat hari ini', en: 'Verse of the day' },
  hadith: { id: 'Hadits hari ini', en: 'Hadith of the day' },
  photo: { id: 'Foto', en: 'Photo' },
  imsak: { id: 'Imsak', en: 'Imsak' },
  /** Dzuhur's name on Fridays. */
  jumuah: { id: 'Jumat', en: "Jumu'ah" },
} satisfies Record<string, LocalText>;

export const PRAYER_NAMES: Record<PrayerKey, LocalText> = {
  subuh: { id: 'Subuh', en: 'Fajr' },
  terbit: { id: 'Terbit', en: 'Sunrise' },
  dzuhur: { id: 'Dzuhur', en: 'Dhuhr' },
  ashar: { id: 'Ashar', en: 'Asr' },
  maghrib: { id: 'Maghrib', en: 'Maghrib' },
  isya: { id: 'Isya', en: 'Isha' },
};

/** Weekday names, Sunday first. Mosques say "Ahad", which Intl's id-ID ("Minggu") does not. */
export const WEEKDAYS: Record<Lang, string[]> = {
  id: ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
export const WEEKDAYS_SHORT: Record<Lang, string[]> = {
  id: WEEKDAYS.id,
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

export const tr = (t: LocalText, lang: Lang): string => t[lang];

/** Display name of a prayer on a given day: Dzuhur is Jumat / Jumu'ah on Fridays. */
export const prayerName = (k: PrayerKey, isFriday: boolean): LocalText =>
  k === 'dzuhur' && isFriday ? STR.jumuah : PRAYER_NAMES[k];
