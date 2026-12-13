import { describe, expect, it } from 'vitest';
import { captiveHook, hostName, isHotspotAddress } from '../src/captive';

const PORTAL = 'http://10.80.0.1/m/';
const names = new Set(['masjid.local', '10.80.0.1', 'localhost', '127.0.0.1']);

/** Runs the hook against a stubbed request that arrived at `local` for `host`. */
function run(host: string | undefined, local: string | undefined) {
  const out = { redirect: null as null | { url: string; code: number }, headers: {} as Record<string, string>, passed: false };
  const reply = {
    header(k: string, v: string) {
      out.headers[k] = v;
      return reply;
    },
    redirect(url: string, code: number) {
      out.redirect = { url, code };
      return reply;
    },
  };
  const hook = captiveHook(names, PORTAL) as unknown as (req: unknown, reply: unknown, done: () => void) => void;
  hook({ headers: host === undefined ? {} : { host }, socket: { localAddress: local } }, reply, () => (out.passed = true));
  return out;
}

const HOTSPOT = '10.80.0.1';

describe('captive portal', () => {
  it('apple probe redirects to portal', () => {
    const r = run('captive.apple.com', HOTSPOT);
    expect(r.redirect).toEqual({ url: PORTAL, code: 302 });
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('android generate_204 redirects', () => {
    expect(run('connectivitycheck.gstatic.com', HOTSPOT).redirect).toEqual({ url: PORTAL, code: 302 });
  });

  it('windows probe redirects', () => {
    expect(run('www.msftconnecttest.com', HOTSPOT).redirect).toEqual({ url: PORTAL, code: 302 });
  });

  it('own names pass through', () => {
    for (const h of ['masjid.local', '10.80.0.1', 'localhost', '127.0.0.1', 'MASJID.local']) expect(run(h, HOTSPOT).passed).toBe(true);
  });

  it('port in Host is ignored', () => {
    expect(run('10.80.0.1:80', HOTSPOT).passed).toBe(true);
    expect(run('localhost:8080', HOTSPOT).passed).toBe(true);
    expect(run('captive.apple.com:80', HOTSPOT).redirect).not.toBeNull();
  });

  it('strips ports from IPv6 literals', () => {
    expect(hostName('[::1]:8080')).toBe('::1');
    expect(hostName('Example.com:80')).toBe('example.com');
  });

  it('redirects only connections that arrived on the hotspot side', () => {
    for (const local of ['10.80.0.1', '10.80.3.255', '::ffff:10.80.0.1']) expect(run('example.com', local).redirect).not.toBeNull();
    for (const local of ['192.168.1.50', '10.80.4.1', '10.79.255.255', '127.0.0.1', '::1', undefined]) {
      const r = run('192.168.1.50', local);
      expect({ local, passed: r.passed, redirect: r.redirect }).toEqual({ local, passed: true, redirect: null });
    }
    expect(run('example.com', '192.168.1.50').passed).toBe(true);
  });

  it('isHotspotAddress is the /22 only', () => {
    expect(isHotspotAddress('10.80.2.9')).toBe(true);
    expect(isHotspotAddress('10.80.4.0')).toBe(false);
    expect(isHotspotAddress('garbage')).toBe(false);
  });

  it('lets a request without Host through', () => {
    expect(run(undefined, HOTSPOT).passed).toBe(true);
  });
});
