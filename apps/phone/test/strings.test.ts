// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { stubStorages } from './memory-storage';
import { getLang, S, setLang, t } from '../src/strings';

beforeEach(stubStorages);

describe('strings', () => {
  it('every key has id and en', () => {
    for (const [key, v] of Object.entries(S)) {
      expect(v.id.trim(), `${key}.id`).not.toBe('');
      expect(v.en.trim(), `${key}.en`).not.toBe('');
    }
  });

  it('t() picks the language', () => {
    expect(t('tabHome', 'id')).toBe('Beranda');
    expect(t('tabHome', 'en')).toBe('Home');
  });

  it('language defaults to Indonesian and is remembered in masjid.lang', () => {
    expect(getLang()).toBe('id');
    setLang('en');
    expect(localStorage.getItem('masjid.lang')).toBe('en');
    expect(getLang()).toBe('en');
    localStorage.setItem('masjid.lang', 'fr');
    expect(getLang()).toBe('id');
  });
});
