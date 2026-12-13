import { join } from 'node:path';
import { buildQuranData } from '../src/build';
import { defaultCacheDir, loadSources, verify } from './fetch.mjs';

try {
  const sources = await loadSources();
  for (const [file, src] of Object.entries(sources)) {
    await verify(join(defaultCacheDir, file), src.sha256);
  }
  const out = join(import.meta.dirname, '..', 'dist');
  const { surahs, ayahs } = await buildQuranData(defaultCacheDir, out);
  console.log(`built ${surahs} surahs, ${ayahs} ayahs into ${out}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
