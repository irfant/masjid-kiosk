// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { QuranIndex } from '@masjid/quran';
import { renderAbout } from '../src/views/about';
import { sample } from './fixture';

const TANZIL = 'Tanzil Quran Text (Uthmani, version 1.1)\nCopyright (C) 2007-2021 Tanzil Project\nLicense: Creative Commons Attribution 3.0';
const index: QuranIndex = {
  version: 1,
  text: { title: 'Tanzil Uthmani', url: 'https://tanzil.net/download/', licence: TANZIL },
  translations: [
    { id: 'id', name: 'Bahasa Indonesia', credit: { title: 'Indonesian Ministry of Religious Affairs', url: 'https://tanzil.net/trans/id.indonesian', licence: 'Translation: Kemenag' } },
    { id: 'en', name: 'Saheeh International', credit: { title: 'Saheeh International', url: 'https://tanzil.net/trans/en.sahih', licence: 'Translation: Saheeh' } },
  ],
  surahs: [],
};

beforeEach(() => {
  document.head.innerHTML = '<meta name="masjid-source-url" content="https://example.org/masjid-kiosk">';
});

describe('about view', () => {
  it('lists photo credits and quran credits', () => {
    const now = new Date();
    const el = renderAbout(sample(), now, 'id', { quran: index, reciter: 'Mishary Alafasy' });
    const text = el.textContent!;
    expect(text).toContain('ROFIQOHHASAN');
    expect(text).toContain('CC BY-SA 4.0');
    expect(text).toContain('Masjid Raya Baiturrahman');
    // Tanzil's notice is shown whole, line breaks included
    expect(el.querySelector('.tanzil')?.textContent).toBe(TANZIL);
    expect(text).toContain('Indonesian Ministry of Religious Affairs');
    expect(text).toContain('Saheeh International');
    expect(text).toContain('Mishary Alafasy');
    // translation header lines are credits, not licences
    expect(text).toContain('Sumber');
    expect(text).not.toMatch(/Lisensi.*Translation: Kemenag/);
    expect(text).toContain('Halaman ini tidak menyimpan data Anda.');
    expect(text).toContain('AGPL-3.0');
    expect(el.querySelector<HTMLAnchorElement>('a[href="https://example.org/masjid-kiosk"]')).not.toBeNull();
    for (const f of ['Plus Jakarta Sans', 'Bricolage Grotesque', 'Noto Naskh Arabic', 'Amiri Quran']) expect(text).toContain(f);
  });

  it('names a known reciter', () => {
    const el = renderAbout(sample(), new Date(), 'id', { quran: index, reciter: 'Alafasy_64kbps' });
    expect(el.textContent!.includes('Mishary Rashid Alafasy')).toBe(true);
  });

  it('still renders, with a not-installed line, when the quran index is missing', () => {
    const el = renderAbout(sample(), new Date(), 'id', { quran: null, reciter: null });
    expect(el.textContent).toContain("Al-Qur'an belum terpasang");
    expect(el.querySelector('.tanzil')).toBeNull();
    expect(el.textContent).toContain('ROFIQOHHASAN');
  });

  it('English labels the translation notes as Source', () => {
    const el = renderAbout(sample(), new Date(), 'en', { quran: index, reciter: null });
    expect(el.textContent).toContain('Source');
    expect(el.textContent).toContain('This page does not store your data.');
  });

  it('says it is loading while the Qur\'an data is not known yet, and notes keep their line breaks', () => {
    const el = renderAbout(sample(), new Date(), 'id', { quran: undefined, reciter: null });
    expect(el.textContent).toContain('Memuat');
    expect(el.textContent).not.toContain('belum terpasang');
    const multi = { ...index, translations: [{ ...index.translations[0]!, credit: { ...index.translations[0]!.credit, licence: 'a\nb' } }] };
    expect(renderAbout(sample(), new Date(), 'id', { quran: multi, reciter: null }).querySelector('.notice')?.textContent).toBe('Sumber: a\nb');
  });

  it('ignores a source URL that is not http(s)', () => {
    document.head.innerHTML = '<meta name="masjid-source-url" content="javascript:alert(1)">';
    const el = renderAbout(sample(), new Date(), 'id', { quran: null, reciter: null });
    expect(el.querySelector('a[href^="javascript"]')).toBeNull();
  });
});
