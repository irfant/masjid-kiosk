import { describe, expect, it } from 'vitest';
import { route } from '../src/router';

describe('route', () => {
  it('routes #/quran/2/5 to surah 2 ayah 5', () => {
    expect(route('#/quran/2/5')).toEqual({ view: 'surah', n: 2, a: 5 });
    expect(route('#/quran/114')).toEqual({ view: 'surah', n: 114 });
  });

  it('routes the plain views', () => {
    expect(route('')).toEqual({ view: 'home' });
    expect(route('#/')).toEqual({ view: 'home' });
    for (const v of ['quran', 'classes', 'agenda', 'audio', 'gallery', 'video', 'about'] as const) {
      expect(route(`#/${v}`)).toEqual({ view: v });
    }
  });

  it('unknown hash goes home', () => {
    expect(route('#/nope')).toEqual({ view: 'home' });
    expect(route('#/quran/0')).toEqual({ view: 'home' });
    expect(route('#/quran/115')).toEqual({ view: 'home' });
    expect(route('#/quran/2/x')).toEqual({ view: 'home' });
    expect(route('#/quran/2/5/9')).toEqual({ view: 'home' });
    expect(route('#/audio/extra')).toEqual({ view: 'home' });
  });
});
