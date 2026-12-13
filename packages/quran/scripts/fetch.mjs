// Downloads the pinned Quran sources into .cache/quran/ (gitignored). The text is not
// committed; each file is checked against the sha256 in sources.json.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const sourcesPath = join(here, '..', 'sources.json');
export const defaultCacheDir = join(here, '..', '..', '..', '.cache', 'quran');

export async function loadSources() {
  return JSON.parse(await readFile(sourcesPath, 'utf8'));
}

/** Resolves when the file's sha256 matches, otherwise throws naming the file. */
export async function verify(path, sha256) {
  const actual = createHash('sha256').update(await readFile(path)).digest('hex');
  if (actual !== sha256) {
    throw new Error(`checksum mismatch for ${path}: expected ${sha256}, got ${actual}`);
  }
}

async function hasValid(path, sha256) {
  try {
    await verify(path, sha256);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    if (err instanceof Error && err.message.startsWith('checksum mismatch')) return false;
    throw err;
  }
}

export async function fetchAll(cacheDir = defaultCacheDir) {
  const sources = await loadSources();
  await mkdir(cacheDir, { recursive: true });
  for (const [file, src] of Object.entries(sources)) {
    const target = join(cacheDir, file);
    if (await hasValid(target, src.sha256)) {
      console.log(`${file}: cached`);
      continue;
    }
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`${file}: download failed with HTTP ${res.status}`);
    await writeFile(target, Buffer.from(await res.arrayBuffer()));
    await verify(target, src.sha256);
    console.log(`${file}: downloaded`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  fetchAll().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
