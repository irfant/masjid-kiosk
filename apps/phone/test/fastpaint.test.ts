// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { stubStorages } from './memory-storage';

const HERE = dirname(fileURLToPath(import.meta.url));
const sample = readFileSync(join(HERE, '../../../fixtures/sample-snapshot.json'), 'utf8');

describe('first paint', () => {
  it('renders the cached snapshot before the network answers', async () => {
    stubStorages();
    sessionStorage.setItem('masjid.snapshot', JSON.stringify({ snapshot: JSON.parse(sample), at: Date.now() - 600_000 }));
    document.head.innerHTML = '<meta name="theme-color" content="#000"><meta name="masjid-api-base" content="">';
    document.body.innerHTML = '<div id="app"></div>';
    let answer!: (r: Response) => void;
    // /api/time answers at once; the snapshot request hangs until the test lets it through.
    const time = JSON.stringify({ now: new Date().toISOString(), clock: { state: 'trusted', reason: 'ntp' } });
    vi.stubGlobal('fetch', vi.fn((u: string) => (u === '/api/time' ? Promise.resolve(new Response(time)) : new Promise<Response>((r) => (answer = r)))));
    await import('../src/main');

    const app = document.getElementById('app')!;
    // fetch has not answered, yet the page already shows the mosque, the hero and the stale banner
    expect(app.querySelector('h1')?.textContent).toBe(JSON.parse(sample).mosque.name);
    expect(app.querySelector('.hero')).not.toBeNull();
    expect(app.querySelector('.stale')).not.toBeNull();

    // the background revalidation then replaces the banner
    answer(new Response(sample, { status: 200 }));
    await new Promise((r) => setTimeout(r, 20));
    expect(app.querySelector('.stale')).toBeNull();
    vi.unstubAllGlobals();
  });
});
