// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubStorages } from './memory-storage';
import { loadSnapshot, resetSnapshotCache } from '../src/data';

const HERE = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(readFileSync(join(HERE, '../../../fixtures/sample-snapshot.json'), 'utf8'));

const ok = () => new Response(JSON.stringify(sample), { status: 200, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  stubStorages();
  resetSnapshotCache();
  document.head.innerHTML = '<meta name="masjid-api-base" content="">';
});
afterEach(() => vi.unstubAllGlobals());

describe('loadSnapshot', () => {
  it('fetches /api/snapshot from the root on the hub and is not stale', async () => {
    const fetchMock = vi.fn(async (..._a: unknown[]) => ok());
    vi.stubGlobal('fetch', fetchMock);
    const r = await loadSnapshot();
    expect(r?.stale).toBe(false);
    expect(r?.snapshot.mosque.name).toBe(sample.mosque.name);
    expect((fetchMock.mock.calls as unknown[][])[0]![0]).toBe('/api/snapshot');
  });

  it('works where AbortSignal.timeout does not exist (iOS < 16, Chrome < 103)', async () => {
    // An AbortSignal without the static `timeout`, as on those browsers.
    vi.stubGlobal('AbortSignal', class {});
    expect((AbortSignal as unknown as { timeout?: unknown }).timeout).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(async (..._a: unknown[]) => ok()));
    const r = await loadSnapshot();
    expect(r?.stale).toBe(false);
    expect(r?.snapshot.mosque.name).toBe(sample.mosque.name);
  });

  it('follows the api-base meta in the dashboard preview', async () => {
    document.head.innerHTML = '<meta name="masjid-api-base" content="/preview/abc">';
    const fetchMock = vi.fn(async (..._a: unknown[]) => ok());
    vi.stubGlobal('fetch', fetchMock);
    await loadSnapshot();
    expect((fetchMock.mock.calls as unknown[][])[0]![0]).toBe('/preview/abc/api/snapshot');
  });

  it('renders from a cached snapshot when /api/snapshot fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (..._a: unknown[]) => ok()));
    await loadSnapshot();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const r = await loadSnapshot();
    expect(r?.snapshot.mosque.name).toBe(sample.mosque.name);
  });

  it('stale flag set on cache', async () => {
    vi.stubGlobal('fetch', vi.fn(async (..._a: unknown[]) => ok()));
    await loadSnapshot();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 503 })));
    expect((await loadSnapshot())?.stale).toBe(true);
  });

  it('after a reload the sessionStorage copy backs a failed fetch, and nothing is in localStorage', async () => {
    vi.stubGlobal('fetch', vi.fn(async (..._a: unknown[]) => ok()));
    await loadSnapshot();
    expect(localStorage.length).toBe(0);
    resetSnapshotCache(); // memory gone, as after a page reload
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const r = await loadSnapshot();
    expect(r?.stale).toBe(true);
    expect(r?.snapshot.version).toBe(sample.version);
  });

  it('returns null with no network and no cache, and rejects a malformed snapshot', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await loadSnapshot()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"version":1}', { status: 200 })));
    expect(await loadSnapshot()).toBeNull();
  });
});
