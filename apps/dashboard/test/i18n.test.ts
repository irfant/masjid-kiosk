import { describe, expect, expectTypeOf, it } from 'vitest';
import { en } from '@/i18n/en';
import { id } from '@/i18n/id';
import { getT, parseLang } from '@/i18n';

describe('i18n', () => {
  it('id and en have the same keys', () => {
    // Type test: checked by `tsc` (package typecheck), which includes test/.
    expectTypeOf<keyof typeof en>().toEqualTypeOf<keyof typeof id>();
    // Runtime check.
    expect(Object.keys(en).sort()).toEqual(Object.keys(id).sort());
    for (const [k, v] of Object.entries(en)) expect(v.trim(), `en.${k}`).not.toBe('');
    for (const [k, v] of Object.entries(id)) expect(v.trim(), `id.${k}`).not.toBe('');
  });

  it('getT returns the language string and fills placeholders', () => {
    expect(getT('id')('nav.overview')).toBe('Ringkasan');
    expect(getT('en')('nav.overview')).toBe('Overview');
    expect(getT('id')('publish.version', { version: 12 })).toBe('Versi 12');
  });

  it('sidebar labels are the Indonesian section names', () => {
    const t = getT('id');
    expect(
      (['overview', 'jadwal', 'khutbah', 'kajian', 'agenda', 'pengumuman', 'kutipan', 'media', 'layar', 'tampilan', 'profil', 'anggota'] as const).map(
        (k) => t(`nav.${k}`),
      ),
    ).toEqual([
      'Ringkasan', 'Jadwal Sholat', 'Khutbah Jumat', 'Kajian', 'Agenda', 'Pengumuman', 'Kutipan', 'Media', 'Layar', 'Tampilan',
      'Profil Masjid', 'Anggota',
    ]);
    expect(t('nav.admin')).toBe('Admin Platform');
  });

  it('parseLang defaults to Indonesian', () => {
    expect(parseLang(undefined)).toBe('id');
    expect(parseLang('fr')).toBe('id');
    expect(parseLang('en')).toBe('en');
  });
});
