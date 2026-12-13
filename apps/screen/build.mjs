// Builds the TV page into dist/: index.html, assets/app.js, assets/app.css and the bundled fonts.
// Nothing in dist/ may load from another host; the bundle test enforces it.
import { build, transform } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontCss } from '@masjid/web/fonts.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
const assets = join(dist, 'assets');

// Theme family name → @fontsource package, file stem and the subsets the TV needs.
// Variable fonts cover every weight the CSS uses (400–800); the static ones only ship the
// weights in use. Bricolage takes the opsz file, as the approved mockup used the opsz axis.
const FONTS = [
  { family: 'Bricolage Grotesque', pkg: '@fontsource-variable/bricolage-grotesque', stem: 'bricolage-grotesque', axis: 'opsz', weight: '200 800', subsets: ['latin', 'latin-ext'] },
  { family: 'Plus Jakarta Sans', pkg: '@fontsource-variable/plus-jakarta-sans', stem: 'plus-jakarta-sans', axis: 'wght', weight: '200 800', subsets: ['latin', 'latin-ext'] },
  { family: 'Figtree', pkg: '@fontsource-variable/figtree', stem: 'figtree', axis: 'wght', weight: '300 900', subsets: ['latin', 'latin-ext'] },
  { family: 'Marcellus', pkg: '@fontsource/marcellus', stem: 'marcellus', weight: '400', subsets: ['latin', 'latin-ext'] },
  { family: 'Noto Naskh Arabic', pkg: '@fontsource-variable/noto-naskh-arabic', stem: 'noto-naskh-arabic', axis: 'wght', weight: '400 700', subsets: ['arabic'] },
  { family: 'Amiri', pkg: '@fontsource/amiri', stem: 'amiri', weight: '400', subsets: ['arabic'] },
];

rmSync(dist, { recursive: true, force: true });
mkdirSync(assets, { recursive: true });

await build({
  entryPoints: [join(here, 'src/main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'none',
  outfile: join(assets, 'app.js'),
  logLevel: 'warning',
});

const styles = await transform(readFileSync(join(here, 'src/styles.css'), 'utf8'), { loader: 'css', minify: true });
writeFileSync(join(assets, 'app.css'), fontCss({ fonts: FONTS, assetsDir: assets, resolveFrom: import.meta.url }) + styles.code);
copyFileSync(join(here, 'index.html'), join(dist, 'index.html'));
