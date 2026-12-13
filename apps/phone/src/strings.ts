import type { Lang, LocalText, PrayerKey } from '@masjid/core';

/** Every phone string, in both languages. The type refuses a pair with a language missing. */
export const S = {
  tabHome: { id: 'Beranda', en: 'Home' },
  tabQuran: { id: "Al-Qur'an", en: "Qur'an" },
  tabClasses: { id: 'Kajian', en: 'Classes' },
  tabs: { id: 'Menu utama', en: 'Main menu' },
  language: { id: 'Ganti bahasa ke English', en: 'Switch language to Indonesian' },
  languageShort: { id: 'EN', en: 'ID' },
  staleBanner: { id: 'Data terakhir', en: 'Last updated' },
  loading: { id: 'Memuat…', en: 'Loading…' },
  offline: {
    id: 'Belum bisa memuat data masjid. Pastikan Wi-Fi masjid tersambung.',
    en: 'Could not load the mosque data. Check that you are on the mosque Wi-Fi.',
  },
  retry: { id: 'Coba lagi', en: 'Try again' },
  clockNotSet: { id: 'Jam belum disetel', en: 'Clock not set' },
  clockUnverified: { id: 'Jam belum diverifikasi', en: 'Clock not verified' },
  clockWaiting: { id: 'Menghubungkan ke jam masjid…', en: 'Connecting to the mosque clock…' },
  iqamahAt: { id: 'Iqamah', en: 'Iqamah' },
  today: { id: 'Hari ini', en: 'Today' },
  seeAll: { id: 'Lihat semua', en: 'See all' },
  news: { id: 'Berita', en: 'News' },
  aboutLink: { id: 'Tentang & kredit', en: 'About & credits' },
  aboutTitle: { id: 'Tentang & kredit', en: 'About & credits' },
  captiveTitle: { id: 'Buka di peramban', en: 'Open in your browser' },
  captiveBody: {
    id: 'Jendela masuk Wi-Fi ini bisa menghentikan audio. Untuk hasil terbaik, buka Safari atau Chrome lalu ketik salah satu alamat berikut:',
    en: 'This Wi-Fi sign-in window may stop audio. For the best experience open Safari or Chrome and type one of these addresses:',
  },
  classesTitle: { id: 'Jadwal kajian', en: 'Class schedule' },
  noClasses: { id: 'Belum ada jadwal kajian.', en: 'No classes scheduled yet.' },
  agendaTitle: { id: 'Agenda masjid', en: 'Mosque events' },
  noEvents: { id: 'Belum ada agenda mendatang.', en: 'No upcoming events.' },
  recordingsTitle: { id: 'Rekaman', en: 'Recordings' },
  noRecordings: { id: 'Belum ada rekaman.', en: 'No recordings yet.' },
  kindSermon: { id: 'Khutbah', en: 'Sermons' },
  kindClass: { id: 'Kajian', en: 'Classes' },
  kindOther: { id: 'Lainnya', en: 'Other' },
  play: { id: 'Putar', en: 'Play' },
  pause: { id: 'Jeda', en: 'Pause' },
  playerLabel: { id: 'Pemutar audio', en: 'Audio player' },
  position: { id: 'Posisi audio', en: 'Audio position' },
  galleryTitle: { id: 'Galeri masjid', en: 'Mosque gallery' },
  noPhotos: { id: 'Belum ada foto.', en: 'No photos yet.' },
  videoTitle: { id: 'Video', en: 'Videos' },
  noVideos: { id: 'Belum ada video untuk ponsel.', en: 'No phone videos yet.' },
  tvOnlyVideos: { id: 'video hanya tampil di layar TV masjid.', en: 'more video(s) only play on the mosque TV.' },
  tvOnlyAll: { id: 'Video hanya tampil di TV masjid.', en: 'Videos only play on the mosque TV.' },
  quranLoading: { id: 'Memuat…', en: 'Loading…' },
  quranSearch: { id: 'Cari surah (nama atau nomor)', en: 'Search surah (name or number)' },
  noMatches: { id: 'Tidak ada surah yang cocok.', en: 'No matching surah.' },
  continueReading: { id: 'Lanjutkan membaca', en: 'Continue reading' },
  ayat: { id: 'ayat', en: 'verses' },
  ayah: { id: 'Ayat', en: 'Verse' },
  allSurahs: { id: 'Semua surah', en: 'All surahs' },
  meccan: { id: 'Makkiyah', en: 'Meccan' },
  medinan: { id: 'Madaniyah', en: 'Medinan' },
  settings: { id: 'Pengaturan bacaan', en: 'Reading settings' },
  textSize: { id: 'Ukuran huruf Arab', en: 'Arabic text size' },
  sizeM: { id: 'Sedang', en: 'Medium' },
  sizeL: { id: 'Besar', en: 'Large' },
  sizeXl: { id: 'Sangat besar', en: 'Extra large' },
  show: { id: 'Tampil', en: 'Show' },
  hide: { id: 'Sembunyi', en: 'Hide' },
  bismillah: { id: 'Bismillah', en: 'Bismillah' },
  playAyah: { id: 'Putar ayat', en: 'Play verse' },
  photoCredits: { id: 'Kredit foto', en: 'Photo credits' },
  quranCredits: { id: "Kredit Al-Qur'an", en: "Qur'an credits" },
  quranMissing: { id: "Al-Qur'an belum terpasang di perangkat ini.", en: "The Qur'an is not installed on this device." },
  arabicText: { id: 'Teks Arab', en: 'Arabic text' },
  translation: { id: 'Terjemahan', en: 'Translation' },
  source: { id: 'Sumber', en: 'Source' },
  reciter: { id: 'Qari', en: 'Reciter' },
  fontLicences: { id: 'Lisensi font', en: 'Font licences' },
  softwareLicence: { id: 'Lisensi perangkat lunak', en: 'Software licence' },
  softwareBody: {
    id: 'Perangkat lunak ini bebas dan terbuka di bawah AGPL-3.0. Kode sumbernya ada di:',
    en: 'This software is free and open under the AGPL-3.0. Its source code is at:',
  },
  privacy: { id: 'Privasi', en: 'Privacy' },
  privacyLine: { id: 'Halaman ini tidak menyimpan data Anda.', en: 'This page does not store your data.' },
  back: { id: 'Kembali', en: 'Back' },
  next: { id: 'Sholat berikutnya', en: 'Next prayer' },
  iqamahIn: { id: 'Menuju iqamah', en: 'Until iqamah' },
  inPrayer: { id: 'Sholat sedang berlangsung', en: 'Prayer in progress' },
  adhan: { id: 'Adzan', en: 'Adhan' },
  iqamah: { id: 'Iqamah', en: 'Iqamah' },
  inTime: { id: 'dalam', en: 'in' },
  hourShort: { id: 'j', en: 'h' },
  minuteShort: { id: 'm', en: 'm' },
  prayerTimes: { id: 'Waktu sholat', en: 'Prayer times' },
  quran: { id: "Al-Qur'an", en: "Qur'an" },
  classes: { id: 'Kajian', en: 'Classes' },
  recordings: { id: 'Rekaman', en: 'Recordings' },
  gallery: { id: 'Galeri', en: 'Gallery' },
  video: { id: 'Video', en: 'Video' },
  verse: { id: 'Ayat hari ini', en: 'Verse of the day' },
  hadith: { id: 'Hadits hari ini', en: 'Hadith of the day' },
  sermon: { id: 'Khutbah Jumat', en: 'Friday sermon' },
  khatib: { id: 'Khatib', en: 'Khatib' },
  imam: { id: 'Imam', en: 'Imam' },
  agenda: { id: 'Agenda masjid', en: 'Mosque events' },
  announcement: { id: 'Pengumuman', en: 'Announcement' },
  jumuah: { id: 'Jumat', en: "Jumu'ah" },
} satisfies Record<string, LocalText>;

export type StringKey = keyof typeof S;

export const t = (key: StringKey, lang: Lang): string => S[key][lang];

const PRAYERS: Record<PrayerKey, LocalText> = {
  subuh: { id: 'Subuh', en: 'Fajr' },
  terbit: { id: 'Terbit', en: 'Sunrise' },
  dzuhur: { id: 'Dzuhur', en: 'Dhuhr' },
  ashar: { id: 'Ashar', en: 'Asr' },
  maghrib: { id: 'Maghrib', en: 'Maghrib' },
  isya: { id: 'Isya', en: 'Isha' },
};

/** Dzuhur is Jumat / Jumu'ah on Fridays. */
export const prayerName = (k: PrayerKey, isFriday: boolean, lang: Lang): string =>
  (k === 'dzuhur' && isFriday ? S.jumuah : PRAYERS[k])[lang];

/** Snapshot text in `lang`, falling back to Indonesian when the English is empty. */
export const lt = (x: LocalText, lang: Lang): string => (lang === 'en' && x.en.trim() ? x.en : x.id);

const LANG_KEY = 'masjid.lang';

export function getLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === 'en' ? 'en' : 'id';
  } catch {
    return 'id';
  }
}

export function setLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {}
}
