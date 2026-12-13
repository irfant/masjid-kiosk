import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUNDLED_FONTS } from '@masjid/core';

const APP = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(APP, 'dist');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

describe('bundle', () => {
  it('builds a self-contained dist with bundled fonts and no external URLs', () => {
    execFileSync(process.execPath, ['build.mjs'], { cwd: APP, stdio: 'pipe' });

    expect(existsSync(join(DIST, 'index.html'))).toBe(true);
    // Relative asset URLs and an empty API base, so the dashboard can host the same file under
    // /preview/<id>/tv by filling in the meta (the hub serves it at /tv).
    const html = readFileSync(join(DIST, 'index.html'), 'utf8');
    expect(html).toContain('<meta name="masjid-api-base" content="">');
    expect(html).toContain('href="assets/app.css"');
    expect(html).toContain('src="assets/app.js"');
    const all = files(DIST);
    const woff2 = all.filter((f) => f.endsWith('.woff2'));
    expect(woff2.length).toBeGreaterThan(0);

    // Every bundled family has an @font-face pointing at a woff2 that exists in dist/assets.
    const css = readFileSync(join(DIST, 'assets', 'app.css'), 'utf8');
    for (const family of BUNDLED_FONTS) {
      const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
      const mine = faces.filter((f) => new RegExp(`font-family:\\s*["']${family}["']`).test(f));
      expect(mine.length, family).toBeGreaterThan(0);
      for (const face of mine) {
        for (const [, file] of face.matchAll(/url\(([^)]+\.woff2)\)/g)) {
          expect(existsSync(join(DIST, 'assets', file!)), file).toBe(true);
        }
      }
    }

    for (const f of all) {
      if (f.endsWith('.woff2')) continue; // compressed binary
      // Licence comments (/*! ... */) may cite the licence URL; nothing else may.
      const text = readFileSync(f, 'utf8').replace(/\/\*![\s\S]*?\*\//g, '');
      expect(text, f).not.toMatch(/fonts\.googleapis\.com|gstatic|https?:\/\//);
    }
  }, 60_000);
});
