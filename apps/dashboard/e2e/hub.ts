import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A real hub agent on port 8081 for the specs that pair one with the local dashboard (ruling P2-R1).
// It serves the built TV page and phone page, with a temporary data directory and recitation
// directory, and the development clock (trusted), like the dev scripts.

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const HUB = 'http://127.0.0.1:8081';

export type HubHandle = {
  start(): void;
  stop(): Promise<void>;
};

/** Whether anything still answers on the hub's port. */
export async function portInUse(): Promise<boolean> {
  try {
    await fetch(`${HUB}/api/version`, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

export async function hubJson<T>(path: string): Promise<{ status: number; body: T | null }> {
  try {
    const res = await fetch(`${HUB}${path}`);
    return { status: res.status, body: res.status === 200 ? ((await res.json()) as T) : null };
  } catch {
    return { status: 0, body: null };
  }
}

/**
 * The agent for `dataDir` (its quran-audio folder is inside it). `start()` loads saved credentials and
 * syncs at once, which is how a spec triggers a sync (the agent clamps its interval to 30 s at least).
 * `stop()` signals the whole process group (tsx runs the agent as a child) and waits until the port is free.
 */
export function hubAgent(dataDir: string, software: string): HubHandle {
  let child: ChildProcess | null = null;
  return {
    start() {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        MASJID_DATA_DIR: dataDir,
        MASJID_STATE_FILE: join(dataDir, 'clock-state.json'),
        MASJID_SCREEN_DIR: join(ROOT, 'apps/screen/dist'),
        MASJID_PHONE_DIR: join(ROOT, 'apps/phone/dist'),
        MASJID_QURAN_AUDIO_DIR: join(dataDir, 'quran-audio'),
        MASJID_CLOUD_URL: 'http://localhost:3000',
        MASJID_SYNC_INTERVAL_S: '5',
        MASJID_DEV_CLOCK: '1',
        MASJID_SOFTWARE_VERSION: software,
        PORT: '8081',
        NODE_ENV: 'development',
      };
      delete env.MASJID_SNAPSHOT_FILE;
      const c = spawn(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, 'apps/hub-agent/src/main.ts')], {
        cwd: ROOT,
        env,
        stdio: ['ignore', 'ignore', 'pipe'],
        detached: true,
      });
      c.stderr?.on('data', (b: Buffer) => {
        const line = b.toString();
        if (/error/i.test(line)) console.warn(`hub-agent: ${line.trim()}`);
      });
      child = c;
    },
    async stop() {
      const h = child;
      child = null;
      if (h?.pid && h.exitCode === null) {
        const group = (sig: NodeJS.Signals) => {
          try {
            process.kill(-h.pid!, sig);
          } catch {
            // already gone
          }
        };
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => (group('SIGKILL'), resolve()), 5000);
          h.once('exit', () => (clearTimeout(timer), resolve()));
          group('SIGTERM');
        });
        group('SIGKILL'); // any grandchild that outlived its parent
      }
      for (let i = 0; i < 50 && (await portInUse()); i++) await new Promise((r) => setTimeout(r, 200));
    },
  };
}
