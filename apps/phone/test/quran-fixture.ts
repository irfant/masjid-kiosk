import type { QuranIndex, SurahFile } from '@masjid/quran';
import { BISMILLAH_SPELLINGS } from '@masjid/quran/bismillah';

export type Spelling = 'plain' | 'shadda' | 'none';

/** Synthetic Qur'an data: placeholder words, never real text. Every surah has 3 ayahs. */
export const AYAHS = 3;

export const quranIndex: QuranIndex = {
  version: 1,
  text: { title: 'Synthetic Arabic', url: 'https://example.org/text', licence: 'Synthetic notice' },
  translations: [
    { id: 'id', name: 'Terjemahan Uji', credit: { title: 'Penerjemah Uji', url: 'https://example.org/id', licence: 'Uji' } },
    { id: 'en', name: 'Test Translation', credit: { title: 'Test Translator', url: 'https://example.org/en', licence: 'Test' } },
  ],
  surahs: Array.from({ length: 114 }, (_, i) => ({
    n: i + 1,
    ayahs: AYAHS,
    ar: `ar-name-${i + 1}`,
    tr: i === 0 ? 'Al-Fatihah' : i === 111 ? 'Al-Ikhlas' : `Surah-${i + 1}`,
    en: i === 0 ? 'The Opening' : i === 111 ? 'Sincerity' : `English ${i + 1}`,
    type: i % 2 ? 'Medinan' : 'Meccan',
  })),
};

/** As in the pinned source, ayah 1 of every surah but 1 and 9 starts with the bismillah. */
export const ayahAr = (n: number, a: number, spelling: Spelling = 'plain'): string =>
  a === 1 && n !== 1 && n !== 9 && spelling !== 'none' ? `${BISMILLAH_SPELLINGS[spelling === 'plain' ? 0 : 1]} ar-${n}-${a}` : `ar-${n}-${a}`;

export const surahFile = (n: number, spelling: Spelling = 'plain'): SurahFile => ({
  n,
  ayahs: Array.from({ length: AYAHS }, (_, i) => ({ a: i + 1, ar: ayahAr(n, i + 1, spelling), id: `id-${n}-${i + 1}`, en: `en-${n}-${i + 1}` })),
});
