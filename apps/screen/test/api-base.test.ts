// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseSnapshot, zonedTimeToInstant, type Snapshot } from '@masjid/core';
import { apiBase, apiUrl } from '@masjid/web';
import { renderScreen } from '../src/render';

const HERE = dirname(fileURLToPath(import.meta.url));
const sample = parseSnapshot(JSON.parse(readFileSync(join(HERE, '../../../fixtures/sample-snapshot.json'), 'utf8'))) as Snapshot;

function setBase(content: string | null) {
  document.head.querySelectorAll('meta[name="masjid-api-base"]').forEach((m) => m.remove());
  if (content === null) return;
  const m = document.createElement('meta');
  m.setAttribute('name', 'masjid-api-base');
  m.setAttribute('content', content);
  document.head.appendChild(m);
}

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  setBase(null);
});

describe('API base (the dashboard hosts the same bundle under /preview/<id>)', () => {
  it("defaults to '' (the hub serves /api and /media at the root)", () => {
    expect(apiBase()).toBe('');
    setBase('');
    expect(apiBase()).toBe('');
    expect(apiUrl('/api/snapshot')).toBe('/api/snapshot');
  });

  it('reads <meta name="masjid-api-base">', () => {
    setBase('/preview/11111111-1111-4111-8111-111111111111');
    expect(apiBase()).toBe('/preview/11111111-1111-4111-8111-111111111111');
    expect(apiUrl('/api/time')).toBe('/preview/11111111-1111-4111-8111-111111111111/api/time');
    setBase('/preview/abc/');
    expect(apiBase()).toBe('/preview/abc');
  });

  it('ignores anything but a same-origin path', () => {
    for (const bad of ['//evil.example', 'https://evil.example', 'preview/x', '/a/../b', '/a b', '/a//b', 'javascript:alert(1)']) {
      setBase(bad);
      expect(apiBase(), bad).toBe('');
    }
  });

  it('media URLs carry the base', () => {
    setBase('/preview/abc');
    const root = document.getElementById('root')!;
    renderScreen(root, {
      snapshot: sample,
      screenId: 'main',
      lang: 'id',
      now: zonedTimeToInstant('2026-11-22', '15:00', sample.mosque.timezone),
      clock: { state: 'trusted', reason: 'ntp' },
      pairing: null,
    });
    const srcs = [...root.querySelectorAll('img[data-src]')].map((i) => i.getAttribute('data-src'));
    expect(srcs.length).toBeGreaterThan(0);
    for (const s of srcs) expect(s).toMatch(/^\/preview\/abc\/media\//);
  });
});
