import type { onRequestHookHandler } from 'fastify';

/** The Host header without its port ("10.80.0.1:80" -> "10.80.0.1", "[::1]:8080" -> "::1"), lowercased. */
export function hostName(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    return end > 0 ? h.slice(1, end) : h;
  }
  const i = h.lastIndexOf(':');
  return i >= 0 && h.indexOf(':') === i ? h.slice(0, i) : h;
}

/** True for an address in the hotspot subnet 10.80.0.0/22 (also as an IPv4-mapped IPv6 address). */
export function isHotspotAddress(addr: string | undefined): boolean {
  const m = /^(?:::ffff:)?10\.80\.([0-3])\.(\d{1,3})$/i.exec(addr ?? '');
  return m !== null && Number(m[2]) <= 255;
}

/**
 * Captive portal: a request for any other host (the OS connectivity probes, or a phone opening a
 * website while on the hotspot, which the hub's DNS answers with its own address) is sent to the
 * phone page. Only connections that arrived on the hotspot side (a local address in 10.80.0.0/22) are
 * redirected: the hub's own screen (loopback) and anyone reaching it by its LAN address are left alone.
 */
export function captiveHook(names: Set<string>, portalUrl: string): onRequestHookHandler {
  return (req, reply, done) => {
    const host = req.headers.host;
    if (!host || names.has(hostName(host)) || !isHotspotAddress(req.socket.localAddress)) return done();
    void reply.header('cache-control', 'no-store').redirect(portalUrl, 302);
  };
}
