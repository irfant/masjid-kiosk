import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNetwork, writeNetworkSettings } from '../src/cloud/network';
import { tempDir } from './helpers';

describe('network settings', () => {
  it('writes network.json 0600 only on change', async () => {
    const dir = tempDir();
    const f = join(dir, 'network.json');
    expect(await writeNetworkSettings(dir, { ssid: 'Masjid', password: 'hunter2hunter2' })).toBe(true);
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ ssid: 'Masjid', password: 'hunter2hunter2' });
    expect(statSync(f).mode & 0o777).toBe(0o600);
    const before = statSync(f).mtimeMs;
    expect(await writeNetworkSettings(dir, { ssid: 'Masjid', password: 'hunter2hunter2' })).toBe(false);
    expect(statSync(f).mtimeMs).toBe(before);
    expect(await writeNetworkSettings(dir, { ssid: 'Masjid', password: null })).toBe(true);
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ ssid: 'Masjid', password: null });
    expect(statSync(f).mode & 0o777).toBe(0o600);
  });

  it('accepts only what hostapd can take', () => {
    expect(parseNetwork({ ssid: 'Masjid', password: null })).toEqual({ ssid: 'Masjid', password: null });
    expect(parseNetwork({ ssid: 'a'.repeat(32), password: 'x'.repeat(63) })).not.toBeNull();
    expect(parseNetwork({ ssid: 'a'.repeat(33), password: null })).toBeNull();
    expect(parseNetwork({ ssid: 'é'.repeat(17), password: null })).toBeNull();
    expect(parseNetwork({ ssid: '', password: null })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'short' })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'x'.repeat(64) })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'pässwörd123' })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: '密码密码密码密码' })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'x'.repeat(64) })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'with space~!' })).not.toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'line\nbreak12' })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: ' leading-space1' })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'trailing-space1 ' })).toBeNull();
    expect(parseNetwork({ ssid: 'ok', password: 'ka"ta\\ban 12' })).not.toBeNull();
    expect(parseNetwork({ ssid: 'ok' })).toBeNull();
    for (const bad of ['bell\u0007', 'del\u007f', 'c1\u0080x', 'c1\u009fx', 'line\nbreak']) {
      expect(parseNetwork({ ssid: bad, password: null }), JSON.stringify(bad)).toBeNull();
    }
    expect(parseNetwork({ ssid: 'Masjid \u00a0Nur \u2013 1', password: null })).not.toBeNull(); // NBSP and en dash are fine
    expect(parseNetwork(null)).toBeNull();
  });
});
