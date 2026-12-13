import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashToken, newPairingCode, newToken } from '../src/tokens';

describe('tokens', () => {
  it('pairing code alphabet and length', () => {
    for (let i = 0; i < 200; i++) expect(newPairingCode()).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  });
  it('newToken is 32 random bytes as base64url', () => {
    const t = newToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken()).not.toBe(t);
  });
  it('hashToken is sha256 hex', () => {
    expect(hashToken('abc')).toBe(createHash('sha256').update('abc').digest('hex'));
    expect(hashToken('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
});
