import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseSnapshot } from '../../../packages/core/src/index';
// @ts-expect-error plain ESM module without types
import { buildSoakSnapshot } from '../make-soak-snapshot.mjs';

const SCRIPT = fileURLToPath(new URL('../make-soak-snapshot.mjs', import.meta.url));
const base = JSON.parse(readFileSync(new URL('../../../fixtures/sample-snapshot.json', import.meta.url), 'utf8'));

describe('make-soak-snapshot (I4)', () => {
  // Saturday 2026-11-28 10:00 WIB.
  const now = new Date('2026-11-28T03:00:00Z');

  it('builds a valid snapshot dated from now with 30 images and one video', () => {
    const { snapshot, files } = buildSoakSnapshot(base, now);
    const s = parseSnapshot(snapshot);
    expect(s.version).toBe(Math.floor(now.getTime() / 1000));
    expect(s.content.sermon!.date).toBe('2026-12-04'); // the coming Friday
    expect(s.content.events.map((e) => e.start)).toEqual([
      '2026-12-01T08:00:00+07:00',
      '2026-12-08T19:30:00+07:00',
      '2026-12-15T08:00:00+07:00',
      '2026-12-22T19:30:00+07:00',
    ]);
    expect(s.content.announcements.length).toBeGreaterThan(0);
    for (const a of s.content.announcements) expect(a.until).toBeUndefined();
    const images = s.content.photos.filter((p) => p.kind === 'image');
    const videos = s.content.photos.filter((p) => p.kind === 'video');
    expect(images).toHaveLength(30);
    expect(new Set(images.map((p) => p.file)).size).toBe(30);
    expect(videos.map((p) => p.file)).toEqual(['sample.mp4']);
    expect(videos[0]!.phone).toBe('sample-phone.mp4');
    for (const n of s.content.news) expect(n.until).toBeUndefined();
    expect(files).toHaveLength(30);
    expect(new Set(files.map((f: { from: string }) => f.from))).toEqual(new Set(base.content.photos.filter((p: { kind?: string }) => (p.kind ?? 'image') === 'image').map((p: { file: string }) => p.file)));
  });

  it('on a Friday the sermon is today', () => {
    const { snapshot } = buildSoakSnapshot(base, new Date('2026-11-27T03:00:00Z'));
    expect(snapshot.content.sermon.date).toBe('2026-11-27');
  });

  it('a later run has a higher version, so the TV reloads it', () => {
    const a = buildSoakSnapshot(base, now).snapshot.version;
    const b = buildSoakSnapshot(base, new Date(now.getTime() + 1000)).snapshot.version;
    expect(b).toBeGreaterThan(a);
  });

  it('CLI --dry-run writes nothing and prints the plan', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--dry-run', '--out', '/nonexistent/soak'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('[dry-run] would write /nonexistent/soak/current.json');
    expect(r.stdout).toContain('30 images');
    expect(spawnSync(process.execPath, [SCRIPT, '--bogus'], { encoding: 'utf8' }).status).toBe(1);
  });
});
