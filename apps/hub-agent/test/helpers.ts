import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'vitest';
import type { ClockProbe } from '../src/clock-service';

export const SAMPLE = fileURLToPath(new URL('../../../fixtures/sample-snapshot.json', import.meta.url));
export const MEDIA = fileURLToPath(new URL('../../../fixtures/media', import.meta.url));

const dirs: string[] = [];
export function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'masjid-test-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

export function dataDirWithSnapshot(): string {
  const d = tempDir();
  cpSync(SAMPLE, join(d, 'current.json'));
  return d;
}

const floorSecond = (d: Date) => new Date(Math.floor(d.getTime() / 1000) * 1000);

/**
 * `rtc` gives the RTC's exact time at the moment of the probe (returned truncated to whole
 * seconds, as sysfs since_epoch does); omitted = nothing to compare. `clock` gives the system
 * time at that moment (`at`); omitted = the same as the RTC, i.e. RTC and system agree.
 */
export function fakeProbe(
  o: { synced?: boolean; present?: boolean; readable?: boolean; rtc?: () => Date | null; clock?: () => Date } = {},
): ClockProbe {
  return {
    ntpStatus: async () => ({ synced: o.synced ?? false }),
    rtc: async () => {
      const exact = o.rtc?.() ?? null;
      return {
        present: o.present ?? true,
        readable: o.readable ?? true,
        time: exact && floorSecond(exact),
        at: exact && (o.clock?.() ?? exact),
      };
    },
  };
}
