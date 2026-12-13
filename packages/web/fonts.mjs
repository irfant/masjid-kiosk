// Shared font bundling for the TV and phone builds. Each app passes its own font list, so the TV
// keeps shipping exactly its six families and the phone adds only what it needs.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';

/**
 * Copies each font's woff2 files into `assetsDir` and returns the CSS (@font-face rules under one
 * SIL OFL licence comment).
 *
 * @param {object} o
 * @param {{family:string,pkg:string,stem:string,axis?:string,weight:string,subsets:string[]}[]} o.fonts
 *   Family name, @fontsource package, file stem, optional variable axis, weight(s), subsets.
 * @param {string} o.assetsDir  Where the woff2 files go.
 * @param {string} o.resolveFrom  `import.meta.url` of the calling build script; packages resolve from there.
 * @param {boolean} [o.hash]  Name files `<name>.<content hash>.woff2` (the phone's immutable caching).
 */
export function fontCss({ fonts, assetsDir, resolveFrom, hash = false }) {
  const require = createRequire(resolveFrom);
  const pkgDir = (pkg) => dirname(require.resolve(`${pkg}/package.json`));
  const faces = [];
  const credits = [];
  for (const f of fonts) {
    const dir = pkgDir(f.pkg);
    const ranges = JSON.parse(readFileSync(join(dir, 'unicode.json'), 'utf8'));
    const meta = JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8'));
    credits.push(`${f.family}: ${meta.license.attribution}`);
    for (const subset of f.subsets) {
      const src = f.axis ? `${f.stem}-${subset}-${f.axis}-normal.woff2` : `${f.stem}-${subset}-${f.weight}-normal.woff2`;
      const from = join(dir, 'files', src);
      let file = basename(src);
      if (hash) {
        const h = createHash('sha256').update(readFileSync(from)).digest('hex').slice(0, 8);
        file = src.replace(/\.woff2$/, `.${h}.woff2`);
      }
      copyFileSync(from, join(assetsDir, file));
      const range = ranges[subset] ?? ranges[`[${subset}]`];
      faces.push(
        `@font-face{font-family:'${f.family}';font-style:normal;font-display:swap;font-weight:${f.weight};` +
          `src:url(${file}) format('woff2');${range ? `unicode-range:${range};` : ''}}`,
      );
    }
  }
  // All families are SIL OFL 1.1; the licence text is the same in each package.
  const ofl = readFileSync(join(pkgDir(fonts[0].pkg), 'LICENSE'), 'utf8').replaceAll('*/', '* /');
  return `/*! Bundled fonts, SIL Open Font License 1.1.\n${credits.join('\n')}\n\n${ofl}*/\n${faces.join('\n')}\n`;
}
