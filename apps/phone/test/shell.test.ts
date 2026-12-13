// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubStorages } from './memory-storage';

const HERE = dirname(fileURLToPath(import.meta.url));
const sample = readFileSync(join(HERE, '../../../fixtures/sample-snapshot.json'), 'utf8');
const hubTime = JSON.stringify({ now: new Date().toISOString(), clock: { state: 'trusted', reason: 'ntp' } });
const settle = () => new Promise((r) => setTimeout(r, 20));

afterEach(() => vi.unstubAllGlobals());

describe('page shell', () => {
  it('renders header, hero, tabs and the language toggle, and shows the stale banner offline', async () => {
    stubStorages();
    document.head.innerHTML = '<meta name="theme-color" content="#000"><meta name="masjid-api-base" content="">';
    document.body.innerHTML = '<div id="app"></div>';
    vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(u === '/api/time' ? hubTime : sample, { status: 200 })));
    await import('../src/main');
    await settle();

    const app = document.getElementById('app')!;
    const name = JSON.parse(sample).mosque.name as string;
    expect(app.querySelector('h1')?.textContent).toBe(name);
    expect(document.title).toBe(name);
    expect(app.querySelector('.hero h2')).not.toBeNull();
    expect(app.querySelectorAll('.strip .pt')).toHaveLength(6);
    expect([...app.querySelectorAll('.tabs a')].map((a) => a.textContent)).toEqual(['Beranda', "Al-Qur'an", 'Kajian']);
    expect(app.querySelector('.stale')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--sky')).toContain('linear-gradient');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toMatch(/^#/);

    const toggle = app.querySelector('[data-act="lang"]') as HTMLElement;
    toggle.focus();
    toggle.click();
    // The rebuild keeps keyboard focus on the same control.
    expect((document.activeElement as HTMLElement | null)?.dataset.act).toBe('lang');
    expect(document.documentElement.lang).toBe('en');
    expect(app.querySelector('.tabs a')?.textContent).toBe('Home');
    expect(localStorage.getItem('masjid.lang')).toBe('en');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(app.querySelector('.stale')?.textContent).toMatch(/^Last updated: \d\d:\d\d$/);
    expect(app.querySelector('h1')?.textContent).toBe(name);
  });
});
