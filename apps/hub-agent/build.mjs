// Bundles the agent (and workspace deps) into dist/main.js, and the recitation download tool into dist/quran-audio.js, so the device runs plain `node`, no tsx.
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, 'dist'), { recursive: true });

await build({
  // main.js is the agent; quran-audio.js is the `masjid-quran-audio` download tool (devices/hub/bin).
  entryPoints: { main: join(here, 'src/main.ts'), 'quran-audio': join(here, 'src/quran-audio.ts') },
  outdir: join(here, 'dist'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: false,
  sourcemap: false,
  logLevel: 'warning',
  // Some bundled dependencies are CommonJS and call require() for Node built-ins.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
});
