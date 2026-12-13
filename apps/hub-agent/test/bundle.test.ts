import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { symlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { dataDirWithSnapshot, tempDir } from './helpers';

const root = fileURLToPath(new URL('..', import.meta.url));
let child: ChildProcess | undefined;
afterEach(() => {
  child?.kill('SIGKILL');
  child = undefined;
});

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

describe('production bundle', () => {
  it('builds dist/main.js and the plain-node bundle serves /api/version', async () => {
    execFileSync('node', ['build.mjs'], { cwd: root });
    execFileSync('node', ['--check', 'dist/main.js'], { cwd: root });
    // it still runs when started through a symlink (how /usr/local/bin entries are often made)
    const link = join(tempDir(), 'tool.js');
    symlinkSync(join(root, 'dist/quran-audio.js'), link);
    expect(execFileSync('node', [link, '--help']).toString()).toContain('masjid-quran-audio fetch');
    // the recitation download tool is bundled beside it and runs as a plain program
    execFileSync('node', ['--check', 'dist/quran-audio.js'], { cwd: root });
    expect(execFileSync('node', ['dist/quran-audio.js', '--help'], { cwd: root }).toString()).toContain('masjid-quran-audio fetch');

    const port = await freePort();
    const data = dataDirWithSnapshot();
    child = spawn('node', ['dist/main.js'], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        MASJID_DATA_DIR: data,
        MASJID_SCREEN_DIR: tempDir(),
        MASJID_STATE_FILE: join(tempDir(), 'clock.json'),
        NODE_ENV: 'production',
      },
    });

    let stderr = '';
    child.stderr?.on('data', (d) => (stderr += String(d)));
    let body: unknown;
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline && body === undefined) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/version`);
        if (r.ok) body = await r.json();
      } catch {
        // not listening yet
      }
      if (body === undefined) await new Promise((r) => setTimeout(r, 250));
    }
    expect(body, `agent stderr:\n${stderr}`).toEqual({ version: 1 });
  }, 40_000);
});
