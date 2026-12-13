import { watch as fsWatch, type FSWatcher } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { parseSnapshot, type Snapshot } from '@masjid/core';

type Logger = { warn(msg: string): void };

const SAFETY_RELOAD_MS = 5 * 60_000;
const REARM_MS = 1000;

function summarize(e: unknown): string {
  const issues = (e as { issues?: Array<{ path: Array<string | number>; message: string }> }).issues;
  if (!Array.isArray(issues)) return String(e);
  return issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
}

export class SnapshotStore {
  private snapshot: Snapshot | null = null;
  private readonly file: string;

  /** Reads `<dir>/current.json` (or `file`) and serves media from `<dir>/media`. */
  constructor(
    private readonly dir: string,
    file?: string,
    private readonly log: Logger = console,
  ) {
    this.file = file ?? join(dir, 'current.json');
  }

  mediaDir(): string {
    return join(this.dir, 'media');
  }

  current(): Snapshot | null {
    return this.snapshot;
  }

  version(): number | null {
    return this.snapshot?.version ?? null;
  }

  /** Loads the file. A missing or invalid file keeps whatever was loaded before. */
  async load(): Promise<void> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.log.warn(`snapshot unreadable: ${String(e)}`);
      return;
    }
    try {
      this.snapshot = parseSnapshot(JSON.parse(text));
    } catch (e) {
      const why = summarize(e);
      this.log.warn(`snapshot invalid, keeping previous: ${why}`);
    }
  }

  /**
   * Calls onChange (debounced 500 ms) when the snapshot file's directory changes, and every
   * 5 minutes as a safety net. Re-arms the watcher after an error. Returns a stop function.
   */
  watch(onChange: () => void, openWatcher: typeof fsWatch = fsWatch): () => void {
    const name = basename(this.file);
    let timer: NodeJS.Timeout | undefined;
    let rearm: NodeJS.Timeout | undefined;
    let w: FSWatcher | undefined;
    let stopped = false;
    const arm = (): void => {
      if (stopped) return;
      try {
        w = openWatcher(dirname(this.file), (_event, changed) => {
          if (changed && changed !== name) return;
          clearTimeout(timer);
          timer = setTimeout(onChange, 500);
        });
        w.on('error', (e) => {
          this.log.warn(`snapshot watcher error, re-arming: ${String(e)}`);
          w?.close();
          schedule();
        });
      } catch (e) {
        this.log.warn(`snapshot watcher failed to start, retrying: ${String(e)}`);
        schedule();
      }
    };
    const schedule = (): void => {
      if (stopped) return;
      clearTimeout(rearm);
      rearm = setTimeout(arm, REARM_MS);
      rearm.unref();
    };
    arm();
    const safety = setInterval(onChange, SAFETY_RELOAD_MS);
    safety.unref();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(rearm);
      clearInterval(safety);
      w?.close();
    };
  }
}
