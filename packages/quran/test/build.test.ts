import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BISMILLAH_SPELLINGS } from '../src/bismillah';
import { buildQuranData } from '../src/build';
import type { QuranIndex, SurahFile } from '../src/types';
// @ts-expect-error plain .mjs module without types
import { verify } from '../scripts/fetch.mjs';

const fixtures = fileURLToPath(new URL('./fixtures', import.meta.url));

async function tmp(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'quran-test-'));
}
async function copyFixtures(): Promise<string> {
  const dir = await tmp();
  await cp(fixtures, dir, { recursive: true });
  return dir;
}
const readJson = async <T>(path: string) => JSON.parse(await readFile(path, 'utf8')) as T;

describe('buildQuranData', () => {
  it('builds index and surah files from fixture', async () => {
    const out = await tmp();
    expect(await buildQuranData(fixtures, out)).toEqual({ surahs: 2, ayahs: 5 });
    const index = await readJson<QuranIndex>(join(out, 'index.json'));
    expect(index.version).toBe(1);
    expect(index.surahs).toEqual([
      { n: 1, ayahs: 3, ar: 'سورة أولى', tr: 'Fixture-One', en: 'The First', type: 'Meccan' },
      { n: 2, ayahs: 2, ar: 'سورة ثانية', tr: 'Fixture-Two', en: 'The Second', type: 'Medinan' },
    ]);
    expect(index.text.url).toContain('tanzil.net');
    expect(index.translations.map((t) => t.id)).toEqual(['id', 'en']);
    const s2 = await readJson<SurahFile>(join(out, 'surah', '002.json'));
    expect(s2.n).toBe(2);
    expect(s2.ayahs.map((a) => [a.a, a.id, a.en])).toEqual([
      [1, 'fixture indonesian four', 'fixture english four'],
      [2, 'fixture indonesian five', 'fixture english five'],
    ]);
  });

  it('surah files round-trip the source text byte for byte', async () => {
    const out = await tmp();
    await buildQuranData(fixtures, out);
    const source = (await readFile(join(fixtures, 'quran-uthmani.txt'), 'utf8'))
      .split('\n')
      .filter((l) => /^\d+\|\d+\|/.test(l));
    const rebuilt: string[] = [];
    for (const n of ['001', '002']) {
      const s = await readJson<SurahFile>(join(out, 'surah', `${n}.json`));
      for (const a of s.ayahs) rebuilt.push(`${s.n}|${a.a}|${a.ar}`);
    }
    expect(rebuilt.join('\n')).toBe(source.join('\n'));
    // inner pipes and trailing/double spaces are kept as-is
    expect(rebuilt[1]).toContain(' | ');
    expect(rebuilt[2]?.endsWith(' ')).toBe(true);
  });

  it('skips # comment lines', async () => {
    const out = await tmp();
    const { ayahs } = await buildQuranData(fixtures, out);
    expect(ayahs).toBe(5);
    const all = await readFile(join(out, 'surah', '002.json'), 'utf8');
    expect(all).not.toContain('FIXTURE');
  });

  it('fails, naming the surah, when ayah 1 of a surah other than 1 and 9 has no known bismillah', async () => {
    const dir = await copyFixtures();
    const path = join(dir, 'quran-uthmani.txt');
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.replace(/^2\|1\|.*$/m, '2|1|x y z'));
    await expect(buildQuranData(dir, await tmp())).rejects.toThrow(/surah 2\b.*bismillah/);
  });

  it('accepts both known spellings of the bismillah', async () => {
    const dir = await copyFixtures();
    const path = join(dir, 'quran-uthmani.txt');
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.replace(/^2\|1\|.*$/m, `2|1|${BISMILLAH_SPELLINGS[1]} x`));
    await expect(buildQuranData(dir, await tmp())).resolves.toEqual({ surahs: 2, ayahs: 5 });
  });

  it('fails when a translation has a different ayah count', async () => {
    const dir = await copyFixtures();
    const path = join(dir, 'en.sahih.txt');
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.replace('2|2|fixture english five\n', ''));
    await expect(buildQuranData(dir, await tmp())).rejects.toThrow(/en\.sahih\.txt/);
  });
});

describe('verify', () => {
  it('build fails on a checksum mismatch', async () => {
    const path = join(fixtures, 'quran-data.xml');
    await expect(verify(path, '0'.repeat(64))).rejects.toThrow(/checksum mismatch.*quran-data\.xml/);
    const { createHash } = await import('node:crypto');
    const good = createHash('sha256').update(await readFile(path)).digest('hex');
    await expect(verify(path, good)).resolves.toBeUndefined();
  });
});
