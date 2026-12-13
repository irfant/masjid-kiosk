import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('defaults PORT to 80, also when empty', () => {
    expect(loadConfig({}).port).toBe(80);
    expect(loadConfig({ PORT: '' }).port).toBe(80);
    expect(loadConfig({ PORT: '8080' }).port).toBe(8080);
  });

  it('defaults the screen dir to apps/screen/dist', () => {
    expect(loadConfig({}).screenDir).toBe(fileURLToPath(new URL('../../screen/dist', import.meta.url)));
    expect(loadConfig({ MASJID_SCREEN_DIR: '/x/dist' }).screenDir).toBe('/x/dist');
  });

  it('clamps the sync and heartbeat intervals', () => {
    const c = loadConfig({ MASJID_CLOUD_URL: 'http://x', MASJID_SYNC_INTERVAL_S: '1', MASJID_HEARTBEAT_INTERVAL_S: '5' });
    expect(c.syncIntervalS).toBe(30);
    expect(c.heartbeatIntervalS).toBe(60);
    expect(loadConfig({}).syncIntervalS).toBe(300);
  });

  it('the portal host is always a hub name, even when MASJID_HUB_NAMES is overridden', () => {
    const c = loadConfig({ MASJID_HUB_NAMES: 'foo.example', MASJID_PORTAL_URL: 'http://192.0.2.7/m/' });
    expect(c.hubNames).toContain('foo.example');
    expect(c.hubNames).toContain('192.0.2.7');
    expect(loadConfig({}).hubNames).toContain('10.80.0.1');
    expect(() => loadConfig({ MASJID_PORTAL_URL: 'not a url' })).not.toThrow();
  });
});
