export type SourceCredit = { title: string; url: string; licence: string };

export type QuranIndex = {
  version: 1;
  text: SourceCredit;
  translations: Array<{ id: 'id' | 'en'; name: string; credit: SourceCredit }>;
  surahs: Array<{
    n: number;
    ayahs: number;
    ar: string;
    tr: string;
    en: string;
    type: 'Meccan' | 'Medinan';
  }>;
};

export type SurahFile = {
  n: number;
  ayahs: Array<{ a: number; ar: string; id: string; en: string }>;
};
