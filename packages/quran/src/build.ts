import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sources from '../sources.json' with { type: 'json' };
import { bismillahPrefix } from './bismillah';
import type { QuranIndex, SourceCredit, SurahFile } from './types';

type Source = { title: string; url: string; licence: string };
const src = sources as Record<string, Source>;
const credit = (file: string): SourceCredit => {
  const s = src[file];
  if (!s) throw new Error(`sources.json has no entry for ${file}`);
  return { title: s.title, url: s.url, licence: s.licence };
};

type Line = { sura: number; aya: number; text: string };

/** Parses Tanzil txt-2 (sura|aya|text). Comment (#) and blank lines are skipped; text is kept as-is. */
function parseTanzil(file: string, raw: string): Map<number, string[]> {
  const bySura = new Map<number, string[]>();
  for (const line of raw.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const m = /^(\d+)\|(\d+)\|/.exec(line);
    if (!m) throw new Error(`${file}: unrecognised line ${JSON.stringify(line.slice(0, 20))}`);
    const entry: Line = { sura: Number(m[1]), aya: Number(m[2]), text: line.slice(m[0].length) };
    const list = bySura.get(entry.sura) ?? [];
    if (entry.aya !== list.length + 1) {
      throw new Error(`${file}: sura ${entry.sura} ayah ${entry.aya} is out of order`);
    }
    list.push(entry.text);
    bySura.set(entry.sura, list);
  }
  return bySura;
}

type Meta = { n: number; ayahs: number; ar: string; tr: string; en: string; type: 'Meccan' | 'Medinan' };

function parseMeta(raw: string): Meta[] {
  const unescape = (s: string) =>
    s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const metas: Meta[] = [];
  for (const tag of raw.match(/<sura\s[^>]*>/g) ?? []) {
    const attr = (name: string) => {
      const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
      if (!m || m[1] === undefined) throw new Error(`quran-data.xml: sura is missing ${name}`);
      return unescape(m[1]);
    };
    const type = attr('type');
    if (type !== 'Meccan' && type !== 'Medinan') throw new Error(`quran-data.xml: bad sura type ${type}`);
    metas.push({ n: Number(attr('index')), ayahs: Number(attr('ayas')), ar: attr('name'), tr: attr('tname'), en: attr('ename'), type });
  }
  metas.sort((a, b) => a.n - b.n);
  return metas;
}

export async function buildQuranData(srcDir: string, outDir: string): Promise<{ surahs: number; ayahs: number }> {
  const read = (f: string) => readFile(join(srcDir, f), 'utf8');
  const metas = parseMeta(await read('quran-data.xml'));
  const ar = parseTanzil('quran-uthmani.txt', await read('quran-uthmani.txt'));
  const id = parseTanzil('id.indonesian.txt', await read('id.indonesian.txt'));
  const en = parseTanzil('en.sahih.txt', await read('en.sahih.txt'));

  const check = (file: string, map: Map<number, string[]>) => {
    if (map.size !== metas.length) throw new Error(`${file}: has ${map.size} surahs, expected ${metas.length}`);
    for (const m of metas) {
      const got = map.get(m.n)?.length ?? 0;
      if (got !== m.ayahs) throw new Error(`${file}: surah ${m.n} has ${got} ayahs, expected ${m.ayahs}`);
    }
  };
  check('quran-uthmani.txt', ar);
  check('id.indonesian.txt', id);
  check('en.sahih.txt', en);

  // The reader shows the bismillah once, as a heading cut from the front of ayah 1; a surah whose ayah 1 starts
  // with some other spelling would be shown with it twice, so the build stops and names it.
  for (const m of metas) {
    if (m.n === 1 || m.n === 9) continue;
    if (bismillahPrefix(ar.get(m.n)?.[0] ?? '') === null) {
      throw new Error(`quran-uthmani.txt: surah ${m.n} ayah 1 does not start with a known bismillah spelling (see src/bismillah.ts)`);
    }
  }

  await mkdir(join(outDir, 'surah'), { recursive: true });
  let ayahs = 0;
  for (const m of metas) {
    const a = ar.get(m.n) ?? [];
    const file: SurahFile = {
      n: m.n,
      ayahs: a.map((text, i) => ({ a: i + 1, ar: text, id: id.get(m.n)?.[i] ?? '', en: en.get(m.n)?.[i] ?? '' })),
    };
    ayahs += file.ayahs.length;
    await writeFile(join(outDir, 'surah', `${String(m.n).padStart(3, '0')}.json`), JSON.stringify(file));
  }

  const index: QuranIndex = {
    version: 1,
    text: credit('quran-uthmani.txt'),
    translations: [
      { id: 'id', name: 'Bahasa Indonesia', credit: credit('id.indonesian.txt') },
      { id: 'en', name: 'Saheeh International', credit: credit('en.sahih.txt') },
    ],
    surahs: metas,
  };
  await writeFile(join(outDir, 'index.json'), JSON.stringify(index));
  return { surahs: metas.length, ayahs };
}
