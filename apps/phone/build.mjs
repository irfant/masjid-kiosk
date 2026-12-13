// Builds the phone page into dist/: index.html, content-hashed assets/app.<hash>.{js,css}, fonts, the
// Quran data (when packages/quran has built it) and a .br and .gz next to every text file.
// Nothing in dist/ may load from another host; the bundle test enforces it.
import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { fontCss } from '@masjid/web/fonts.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
const assets = join(dist, 'assets');
const quranDist = join(here, '../../packages/quran/dist');

// Only the families the phone page uses. Themes name any of the TV's fonts; a family not listed here
// falls back to the system font on the phone, which keeps the page light.
const FONTS = [
  { family: 'Plus Jakarta Sans', pkg: '@fontsource-variable/plus-jakarta-sans', stem: 'plus-jakarta-sans', axis: 'wght', weight: '200 800', subsets: ['latin'] },
  { family: 'Bricolage Grotesque', pkg: '@fontsource-variable/bricolage-grotesque', stem: 'bricolage-grotesque', axis: 'opsz', weight: '200 800', subsets: ['latin'] },
  { family: 'Noto Naskh Arabic', pkg: '@fontsource-variable/noto-naskh-arabic', stem: 'noto-naskh-arabic', axis: 'wght', weight: '400 700', subsets: ['arabic'] },
  { family: 'Amiri Quran', pkg: '@fontsource/amiri-quran', stem: 'amiri-quran', weight: '400', subsets: ['arabic'] },
];

// The source repository shown on the About page. Forks set MASJID_SOURCE_URL to their own repository so the page
// (AGPL-3.0 section 13) points worshippers at the project's actual source.
const SOURCE_URL = process.env.MASJID_SOURCE_URL ?? 'https://github.com/irfant/masjid-kiosk';
if (!/^https?:\/\/[^\s"'<>&]+$/.test(SOURCE_URL)) throw new Error(`MASJID_SOURCE_URL must be an http(s) URL, got: ${SOURCE_URL}`);

const hashOf = (buf) => createHash('sha256').update(buf).digest('base64url').slice(0, 8);

rmSync(dist, { recursive: true, force: true });
mkdirSync(assets, { recursive: true });

const js = await build({
  entryPoints: [join(here, 'src/main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'none',
  outdir: assets,
  entryNames: 'app.[hash]',
  metafile: true,
  logLevel: 'warning',
});
const jsName = Object.keys(js.metafile.outputs).map((f) => f.split('/').pop()).find((f) => f.endsWith('.js'));

const styles = await transform(readFileSync(join(here, 'src/styles.css'), 'utf8'), { loader: 'css', minify: true });
const css = fontCss({ fonts: FONTS, assetsDir: assets, resolveFrom: import.meta.url, hash: true }) + styles.code;
const cssName = `app.${hashOf(css)}.css`;
writeFileSync(join(assets, cssName), css);

writeFileSync(
  join(dist, 'index.html'),
  readFileSync(join(here, 'index.html'), 'utf8').replace('name="masjid-source-url" content=""', `name="masjid-source-url" content="${SOURCE_URL}"`)
    .replace('assets/app.css', `assets/${cssName}`).replace('assets/app.js', `assets/${jsName}`),
);

// Quran data is optional: a fresh clone has not run `build:data` yet, and the reader then says so.
if (existsSync(join(quranDist, 'index.json'))) cpSync(quranDist, join(dist, 'quran'), { recursive: true });

// Precompressed copies for the hub to serve; fonts (woff2) are already compressed.
function compressAll(dir) {
  for (const e of readdirSync(dir)) {
    const f = join(dir, e);
    if (statSync(f).isDirectory()) compressAll(f);
    else if (/\.(html|js|css|json|svg)$/.test(e)) {
      const buf = readFileSync(f);
      writeFileSync(`${f}.gz`, gzipSync(buf, { level: 9 }));
      writeFileSync(`${f}.br`, brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }));
    }
  }
}
compressAll(dist);
