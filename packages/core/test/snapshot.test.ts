import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseSnapshot } from '../src/snapshot';

const fixturePath = new URL('../../../fixtures/sample-snapshot.json', import.meta.url);
const loadFixture = (): Record<string, any> => JSON.parse(readFileSync(fixturePath, 'utf8'));

describe('parseSnapshot', () => {
  it('parses sample snapshot', () => {
    expect(parseSnapshot(loadFixture()).mosque.timezone).toBe('Asia/Jakarta');
  });

  it('still parses where Intl.supportedValuesOf is missing (iOS < 15.4, Chrome < 99)', async () => {
    const original = Intl.supportedValuesOf;
    // @ts-expect-error simulating an older engine
    delete Intl.supportedValuesOf;
    try {
      expect(typeof Intl.supportedValuesOf).toBe('undefined');
      vi.resetModules();
      const mod = await import('../src/snapshot');
      expect(mod.parseSnapshot(loadFixture()).mosque.timezone).toBe('Asia/Jakarta');
    } finally {
      Intl.supportedValuesOf = original;
      vi.resetModules();
    }
  });

  it('rejects unknown timezone', () => {
    const fixture = loadFixture();
    fixture.mosque.timezone = 'Mars/Base';
    expect(() => parseSnapshot(fixture)).toThrow();
  });

  it('rejects bad HH:MM', () => {
    const fixture = loadFixture();
    fixture.jumuah.time = '25:00';
    expect(() => parseSnapshot(fixture)).toThrow();
  });

  it('defaults quiet minutes', () => {
    const fixture = loadFixture();
    delete fixture.quiet;
    expect(parseSnapshot(fixture).quiet).toEqual({
      dailyMinutes: 8,
      jumuahMinutes: 40,
      tarawihMinutes: 75,
      special: [],
    });
  });

  it('photos default to images and may be mp4 videos (R24)', () => {
    const fixture = loadFixture();
    const photo = fixture.content.photos[0];
    fixture.content.photos.push({ ...photo, kind: 'video', file: 'sample.mp4' });
    const parsed = parseSnapshot(fixture).content.photos;
    expect(parsed[0]!.kind).toBe('image');
    expect(parsed.at(-1)!.kind).toBe('video');
    fixture.content.photos.push({ ...photo, kind: 'video', file: 'clip.mov' });
    expect(() => parseSnapshot(fixture)).toThrow(/mp4/);
    fixture.content.photos.pop();
    fixture.content.photos.push({ ...photo, kind: 'gif' });
    expect(() => parseSnapshot(fixture)).toThrow();
  });

  const audioItem = { file: 'kajian-1.mp3', title: { id: 'Kajian Subuh', en: 'Dawn talk' }, speaker: 'Ustadz A', date: '2026-11-20', kind: 'sermon', durationS: 1800, bytes: 12_000_000 };

  it('accepts audio items', () => {
    const f = loadFixture();
    f.content.audio = [audioItem, { ...audioItem, file: 'b.m4a', kind: 'class', date: undefined, durationS: undefined }];
    expect(parseSnapshot(f).content.audio).toHaveLength(2);
    const g = loadFixture();
    delete g.content.audio;
    expect(parseSnapshot(g).content.audio).toEqual([]);
  });

  it('rejects audio with a non-mp3/m4a file', () => {
    const f = loadFixture();
    f.content.audio = [{ ...audioItem, file: 'kajian.wav' }];
    expect(() => parseSnapshot(f)).toThrow(/mp3|m4a/);
    f.content.audio = [{ ...audioItem, kind: 'podcast' }];
    expect(() => parseSnapshot(f)).toThrow();
  });

  it('phone variant only on video items', () => {
    const f = loadFixture();
    const photo = f.content.photos[0];
    f.content.photos = [{ ...photo, kind: 'video', file: 'a.mp4', phone: 'a-phone.mp4' }];
    expect(parseSnapshot(f).content.photos[0]!.phone).toBe('a-phone.mp4');
    f.content.photos = [{ ...photo, kind: 'image', phone: 'a-phone.mp4' }];
    expect(() => parseSnapshot(f)).toThrow(/phone/);
    f.content.photos = [{ ...photo, kind: 'video', file: 'a.mp4', phone: 'a-phone.mov' }];
    expect(() => parseSnapshot(f)).toThrow(/mp4/);
  });

  it('news items carry optional windows', () => {
    const f = loadFixture();
    f.content.news = [{ text: { id: 'A', en: '' } }, { text: { id: 'B', en: '' }, from: '2026-11-01T00:00:00Z', until: '2026-12-01T00:00:00Z' }];
    expect(parseSnapshot(f).content.news[1]!.until).toBe('2026-12-01T00:00:00Z');
    f.content.news = [{ id: 'A', en: '' }];
    expect(() => parseSnapshot(f)).toThrow();
  });
});

describe('fixtures/sample-snapshot.json media', () => {
  it('every referenced file exists in fixtures/media', () => {
    const s = parseSnapshot(loadFixture());
    const names = [
      ...s.content.photos.flatMap((p) => [p.file, ...(p.phone ? [p.phone] : [])]),
      ...s.content.audio.map((a) => a.file),
      ...(s.mosque.logo ? [s.mosque.logo] : []),
    ];
    expect(names.length).toBeGreaterThan(5);
    for (const n of names) expect(existsSync(new URL(`../../../fixtures/media/${n}`, import.meta.url)), n).toBe(true);
  });
});
