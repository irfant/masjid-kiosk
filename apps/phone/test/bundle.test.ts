import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const APP = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(APP, 'dist');
const QURAN = fileURLToPath(new URL('../../../packages/quran/dist', import.meta.url));
const KB = 1024;
/** The host `build.mjs` writes into the source-URL meta tag. */
const sourceHost = new URL(process.env.MASJID_SOURCE_URL ?? 'https://github.com/irfant/masjid-kiosk').host;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

describe('bundle', () => {
  it('builds a small, self-contained, hashed and precompressed dist', () => {
    execFileSync(process.execPath, ['build.mjs'], { cwd: APP, stdio: 'pipe' });
    const assets = readdirSync(join(DIST, 'assets'));
    const js = assets.filter((f) => /^app\.[0-9A-Za-z_-]{6,}\.js$/.test(f));
    const css = assets.filter((f) => /^app\.[0-9A-Za-z_-]{6,}\.css$/.test(f));
    expect(js).toHaveLength(1);
    expect(css).toHaveLength(1);

    // Relative references so the page works at /m/ and /preview/<id>/m/.
    const html = readFileSync(join(DIST, 'index.html'), 'utf8');
    expect(html).toContain(`src="assets/${js[0]}"`);
    expect(html).toContain(`href="assets/${css[0]}"`);
    expect(html).toContain('<meta name="masjid-api-base" content="">');
    // The About page reads the source repository from this tag (a placeholder unless MASJID_SOURCE_URL is set).
    expect(html).toMatch(/<meta name="masjid-source-url" content="https?:\/\/[^"]+">/);
    expect(html).toMatch(/<html lang="id">/);
    expect(html).toContain('width=device-width');
    expect(html).toContain('name="theme-color"');

    const gz = (f: string) => gunzipSync(readFileSync(join(DIST, 'assets', `${f}.gz`))).length;
    // The limits are on the gzipped size (fonts excluded).
    const jsGz = readFileSync(join(DIST, 'assets', `${js[0]}.gz`)).length;
    const cssGz = readFileSync(join(DIST, 'assets', `${css[0]}.gz`)).length;
    expect(jsGz, `js ${jsGz} B gz`).toBeLessThanOrEqual(60 * KB);
    expect(cssGz, `css ${cssGz} B gz`).toBeLessThanOrEqual(25 * KB);
    expect(gz(js[0]!)).toBe(readFileSync(join(DIST, 'assets', js[0]!)).length);

    // Every asset has a content hash in its name and .br and .gz copies (fonts are already compressed).
    for (const f of assets) {
      if (/\.(br|gz)$/.test(f)) continue;
      expect(f, f).toMatch(/\.[0-9A-Za-z_-]{6,}\.(js|css|woff2)$/);
      if (!f.endsWith('.woff2')) {
        expect(existsSync(join(DIST, 'assets', `${f}.br`)), `${f}.br`).toBe(true);
        expect(existsSync(join(DIST, 'assets', `${f}.gz`)), `${f}.gz`).toBe(true);
      }
    }
    expect(existsSync(join(DIST, 'index.html.br'))).toBe(true);
    expect(existsSync(join(DIST, 'index.html.gz'))).toBe(true);

    // Fonts: the four families are bundled and each @font-face points at a file in dist.
    const cssText = readFileSync(join(DIST, 'assets', css[0]!), 'utf8');
    for (const family of ['Plus Jakarta Sans', 'Bricolage Grotesque', 'Noto Naskh Arabic', 'Amiri Quran']) {
      expect(cssText, family).toMatch(new RegExp(`font-family:\\s*["']${family}["']`));
    }
    for (const [, file] of cssText.matchAll(/url\(([^)]+\.woff2)\)/g)) {
      expect(existsSync(join(DIST, 'assets', file!)), file).toBe(true);
    }

    // The Quran data is copied in when packages/quran has built it (a missing build must not fail this one).
    if (existsSync(join(QURAN, 'index.json'))) {
      expect(existsSync(join(DIST, 'quran', 'index.json'))).toBe(true);
      expect(existsSync(join(DIST, 'quran', 'surah', '001.json'))).toBe(true);
    }

    // Nothing the page loads (html, js, css) may reference another host. The Quran JSON is data: its
    // credits cite the Tanzil source URLs as text, which the About page shows, and nothing fetches them.
    for (const f of files(DIST)) {
      if (!/\.(html|js|css)$/.test(f)) continue;
      // Licence comments (/*! ... */) may cite the licence URL; nothing else may.
      const text = readFileSync(f, 'utf8').replace(/\/\*![\s\S]*?\*\//g, '');
      expect(text, f).not.toMatch(/fonts\.googleapis\.com|gstatic/);
      // The only addresses in the page are the ones it shows as text: the hub's own names for the
      // browser hint, and the source repository (the build's placeholder host unless MASJID_SOURCE_URL is set).
      const hosts = [...text.matchAll(/https?:\/\/([^\s/"'<>)]+)/g)].map((m) => m[1]!);
      for (const h of hosts) expect(['masjid.local', '10.80.0.1', sourceHost], `${f}: ${h}`).toContain(h);
    }
  }, 120_000);
});
