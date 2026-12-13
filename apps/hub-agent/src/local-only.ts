import type { preHandlerHookHandler } from 'fastify';

/** 127.0.0.0/8, ::1 and the IPv4-mapped forms. Anything else, or nothing, is not loopback. */
export function isLoopback(addr: string | undefined): boolean {
  if (!addr) return false;
  const a = addr.toLowerCase().replace(/^::ffff:/, '');
  return a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

/**
 * Admin routes (the pairing screen, later setup routes) answer only on a connection that arrived
 * at a loopback address, i.e. from the hub's own browser. The hotspot side gets the ordinary 404.
 */
export function localOnly(): preHandlerHookHandler {
  return (req, reply, done) => {
    if (isLoopback(req.socket.localAddress)) return done();
    void reply.callNotFound();
  };
}
