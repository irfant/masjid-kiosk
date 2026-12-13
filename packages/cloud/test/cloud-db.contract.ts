// Behaviour every CloudDb must share. Run against MemoryCloudDb (cloud-db.test.ts) and
// SupabaseCloudDb on the local stack (cloud.int.test.ts), so the fake used by the unit
// tests cannot drift from the real database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CloudDb } from '../src/cloud-db';
import { hashToken, newPairingCode, newToken } from '../src/tokens';

export type PublishRowView = {
  version: number;
  allocated_version: number;
  last_error: string | null;
  published_at: string | null;
  published_media: unknown;
};
export type DeviceRowView = {
  mosque_id: string | null;
  screen_id: string | null;
  token_hash: string | null;
  paired_at: string | null;
  last_heartbeat_at: string | null;
  last_version: number | null;
  software_version: string | null;
  health: unknown;
  revoked_at: string | null;
};

export type Harness = {
  db: CloudDb;
  /** A mosque with screens `main` and `women`, never published. */
  mosqueId: string;
  /** A second mosque, for isolation checks. */
  otherMosqueId: string;
  publicKey: string;
  screenId(mosqueId: string, key: string): Promise<string>;
  publishRow(mosqueId: string): Promise<PublishRowView>;
  deviceRow(id: string): Promise<DeviceRowView | null>;
  /** Stores the owner's hotspot settings (shape of mosque_network.network) for a mosque. */
  setNetwork(mosqueId: string, network: { ssid?: string; password?: string | null }): Promise<void>;
  /** Remember a device created outside a mosque so cleanup can remove it. */
  track(deviceId: string): void;
  cleanup(): Promise<void>;
};

const MIN = 60_000;

export function cloudDbContract(name: string, make: () => Promise<Harness>) {
  describe(`CloudDb contract: ${name}`, () => {
    let h: Harness;
    beforeAll(async () => {
      h = await make();
    });
    afterAll(async () => {
      await h?.cleanup();
    });

    async function newPairing(now: Date, expiresInMs = 15 * MIN) {
      for (;;) {
        const code = newPairingCode();
        const r = await h.db.createPairing({
          code, secretHash: hashToken('secret'), expiresAt: new Date(now.getTime() + expiresInMs), softwareVersion: '1.0.0', now,
        });
        if (r !== 'code_taken') {
          h.track(r.deviceId);
          return { code, deviceId: r.deviceId };
        }
      }
    }

    it('mosquePublicKey and screenIdByKey resolve, unknowns are null', async () => {
      expect(await h.db.mosquePublicKey(h.mosqueId)).toBe(h.publicKey);
      expect(await h.db.mosquePublicKey('00000000-0000-4000-8000-00000000dead')).toBeNull();
      expect(await h.db.screenIdByKey(h.mosqueId, 'main')).toBe(await h.screenId(h.mosqueId, 'main'));
      expect(await h.db.screenIdByKey(h.mosqueId, 'nope')).toBeNull();
      // Keys are per mosque: the other mosque's `main` is its own screen.
      const otherMain = await h.db.screenIdByKey(h.otherMosqueId, 'main');
      expect(otherMain).not.toBeNull();
      expect(otherMain).not.toBe(await h.screenId(h.mosqueId, 'main'));
    });

    it('mosqueNetwork defaults the ssid, then follows the owner\'s settings', async () => {
      const m = h.mosqueId;
      const none = await h.db.mosqueNetwork(m);
      expect(none.password).toBeNull();
      expect(none.ssid).toMatch(/^Masjid .* – Info$|^Masjid /u);
      expect(Buffer.byteLength(none.ssid)).toBeLessThanOrEqual(32);
      await h.setNetwork(m, { ssid: 'Jamaah Al-Ikhlas', password: 'sandi-jamaah-77' });
      expect(await h.db.mosqueNetwork(m)).toEqual({ ssid: 'Jamaah Al-Ikhlas', password: 'sandi-jamaah-77' });
      await h.setNetwork(m, { ssid: 'Jamaah Al-Ikhlas' });
      expect(await h.db.mosqueNetwork(m)).toEqual({ ssid: 'Jamaah Al-Ikhlas', password: null });
      // the other mosque is unaffected
      expect((await h.db.mosqueNetwork(h.otherMosqueId)).ssid).not.toBe('Jamaah Al-Ikhlas');
      await h.setNetwork(m, {});
    });

    it('nextVersion hands out distinct increasing numbers, even concurrently, without publishing', async () => {
      const got = await Promise.all(Array.from({ length: 8 }, () => h.db.nextVersion(h.otherMosqueId)));
      expect(new Set(got).size).toBe(8);
      expect([...got].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      const row = await h.publishRow(h.otherMosqueId);
      expect(row.version).toBe(0);
      expect(row.allocated_version).toBe(8);
      expect((await h.db.publishedState(h.otherMosqueId))?.version).toBe(0);
    });

    it('recordPublish sets the published version, clears last_error and never goes backwards', async () => {
      const m = h.otherMosqueId;
      await h.db.recordPublishError(m, 'rusak', new Date('2026-11-23T02:59:00Z'));
      expect((await h.publishRow(m)).last_error).toBe('rusak');
      const media = [{ file: `${'a'.repeat(64)}.jpg`, sha256: 'a'.repeat(64), bytes: 10 }];
      expect(await h.db.recordPublish(m, 7, null, media, new Date('2026-11-23T03:00:00Z'))).toBe(7);
      let row = await h.publishRow(m);
      expect(row.version).toBe(7);
      expect(row.last_error).toBeNull();
      expect(new Date(row.published_at!).toISOString()).toBe('2026-11-23T03:00:00.000Z');
      expect(await h.db.publishedState(m)).toEqual({ version: 7, media });
      // An older publish finishing late does not roll the version back.
      expect(await h.db.recordPublish(m, 5, null, [], new Date('2026-11-23T03:01:00Z'))).toBe(7);
      row = await h.publishRow(m);
      expect(row.version).toBe(7);
      expect(await h.db.publishedState(m)).toEqual({ version: 7, media });
      // A later allocation continues past the published version.
      expect(await h.db.nextVersion(m)).toBe(9);
      await h.db.recordPublishError(m, 'lagi', new Date('2026-11-23T03:02:00Z'));
      expect((await h.publishRow(m)).version).toBe(7);
      // A publish whose attempt started before that error keeps it; a later one clears it.
      expect(await h.db.recordPublish(m, 8, null, [], new Date('2026-11-23T03:01:30Z'))).toBe(8);
      expect((await h.publishRow(m)).last_error).toBe('lagi');
      expect(await h.db.recordPublish(m, 9, null, [], new Date('2026-11-23T03:02:00Z'))).toBe(9);
      expect((await h.publishRow(m)).last_error).toBeNull();
    });

    it('createPairing makes an unpaired hub; a live code cannot be reused', async () => {
      const now = new Date();
      const { code, deviceId } = await newPairing(now);
      const p = await h.db.getPairingByDevice(deviceId);
      expect(p).toMatchObject({ code, device_id: deviceId, secret_hash: hashToken('secret'), claimed_at: null, token_once: null });
      expect(new Date(p!.expires_at).getTime()).toBe(now.getTime() + 15 * MIN);
      const d = await h.deviceRow(deviceId);
      expect(d).toMatchObject({ mosque_id: null, token_hash: null, software_version: '1.0.0' });
      expect(
        await h.db.createPairing({ code, secretHash: hashToken('x'), expiresAt: new Date(now.getTime() + MIN), softwareVersion: '1', now }),
      ).toBe('code_taken');
      expect(await h.db.getPairingByDevice('00000000-0000-4000-8000-00000000dead')).toBeNull();
    });

    it('createPairing removes unpaired devices older than an hour, but not paired ones', async () => {
      const t0 = new Date();
      const stale = await newPairing(t0);
      const paired = await newPairing(t0);
      const token = newToken();
      expect((await h.db.claimPairing(paired.code, h.mosqueId, null, hashToken(token), token, t0)).ok).toBe(true);
      const later = new Date(t0.getTime() + 61 * MIN);
      await newPairing(later);
      expect(await h.deviceRow(stale.deviceId)).toBeNull();
      expect(await h.db.getPairingByDevice(stale.deviceId)).toBeNull();
      expect(await h.deviceRow(paired.deviceId)).not.toBeNull();
    });

    it('claimPairing pairs the device once, only before expiry, and hands the token over once', async () => {
      const now = new Date();
      const { code, deviceId } = await newPairing(now);
      const screen = await h.screenId(h.mosqueId, 'women');
      const token = newToken();

      expect(await h.db.claimPairing('ZZZZZZ', h.mosqueId, screen, hashToken(token), token, now)).toEqual({ ok: false, reason: 'not_found' });
      expect(await h.db.claimPairing(code, h.mosqueId, screen, hashToken(token), token, new Date(now.getTime() + 16 * MIN)))
        .toEqual({ ok: false, reason: 'expired' });
      expect(await h.db.takeTokenOnce(deviceId)).toBeNull();

      expect(await h.db.claimPairing(code, h.mosqueId, screen, hashToken(token), token, now)).toEqual({ ok: true, deviceId });
      const other = newToken();
      expect(await h.db.claimPairing(code, h.otherMosqueId, null, hashToken(other), other, now))
        .toEqual({ ok: false, reason: 'already_claimed' });

      const d = await h.deviceRow(deviceId);
      expect(d).toMatchObject({ mosque_id: h.mosqueId, screen_id: screen, token_hash: hashToken(token), revoked_at: null });
      expect(await h.db.deviceScreenKey(deviceId)).toBe('women');
      expect(d!.paired_at).not.toBeNull();
      expect(await h.db.deviceByTokenHash(hashToken(token))).toMatchObject({ id: deviceId, mosque_id: h.mosqueId, revoked_at: null });
      expect(await h.db.deviceByTokenHash(hashToken(other))).toBeNull();

      const takes = await Promise.all([h.db.takeTokenOnce(deviceId), h.db.takeTokenOnce(deviceId), h.db.takeTokenOnce(deviceId)]);
      expect(takes.filter((t) => t !== null)).toEqual([token]);
      expect(await h.db.takeTokenOnce(deviceId)).toBeNull();
      expect((await h.db.getPairingByDevice(deviceId))?.token_once).toBeNull();
    });

    it('updateDeviceSeen and revokeDevice (scoped to the mosque)', async () => {
      const now = new Date();
      const { code, deviceId } = await newPairing(now);
      const token = newToken();
      await h.db.claimPairing(code, h.mosqueId, null, hashToken(token), token, now);
      // Paired without a screen: no key (the hub then shows `main`). Unknown devices: none either.
      expect(await h.db.deviceScreenKey(deviceId)).toBeNull();
      expect(await h.db.deviceScreenKey('00000000-0000-4000-8000-00000000dead')).toBeNull();

      const at = new Date('2026-11-23T04:00:00Z');
      const health = { softwareVersion: '1.2.0', freeDiskMB: 900 };
      await h.db.updateDeviceSeen(deviceId, { last_heartbeat_at: at, health, software_version: '1.2.0', last_version: 4 });
      await h.db.updateDeviceSeen(deviceId, { last_version: 5 });
      const d = await h.deviceRow(deviceId);
      expect(d).toMatchObject({ health, software_version: '1.2.0', last_version: 5 });
      expect(new Date(d!.last_heartbeat_at!).toISOString()).toBe(at.toISOString());

      expect(await h.db.revokeDevice(deviceId, h.otherMosqueId, now)).toBe(false);
      expect(await h.db.deviceByTokenHash(hashToken(token))).not.toBeNull();
      expect(await h.db.revokeDevice(deviceId, h.mosqueId, now)).toBe(true);
      expect(await h.db.deviceByTokenHash(hashToken(token))).toBeNull();
      const r = await h.deviceRow(deviceId);
      expect(r!.revoked_at).not.toBeNull();
      expect(r!.token_hash).toBeNull();
    });

    it("a device cannot be put on another mosque's screen; the code stays usable", async () => {
      const now = new Date();
      const { code, deviceId } = await newPairing(now);
      const foreign = await h.screenId(h.otherMosqueId, 'main');
      const token = newToken();
      await expect(h.db.claimPairing(code, h.mosqueId, foreign, hashToken(token), token, now)).rejects.toThrow();
      expect((await h.deviceRow(deviceId))!.mosque_id).toBeNull();
      expect(await h.db.takeTokenOnce(deviceId)).toBeNull();
      expect(await h.db.claimPairing(code, h.mosqueId, await h.screenId(h.mosqueId, 'main'), hashToken(token), token, now))
        .toEqual({ ok: true, deviceId });
    });

    it('countPendingPairings counts unclaimed, unexpired codes', async () => {
      const now = new Date();
      const before = await h.db.countPendingPairings(now);
      const { code } = await newPairing(now);
      expect(await h.db.countPendingPairings(now)).toBe(before + 1);
      const token = newToken();
      await h.db.claimPairing(code, h.mosqueId, null, hashToken(token), token, now);
      expect(await h.db.countPendingPairings(now)).toBe(before);
      await newPairing(now);
      expect(await h.db.countPendingPairings(new Date(now.getTime() + 16 * MIN))).toBeLessThanOrEqual(before);
    });

    it('a plaintext token not collected within 15 minutes is wiped by the next pairStart', async () => {
      const t0 = new Date(Date.now() - 20 * MIN);
      const { code, deviceId } = await newPairing(t0);
      const token = newToken();
      expect((await h.db.claimPairing(code, h.mosqueId, null, hashToken(token), token, new Date(t0.getTime() + MIN))).ok).toBe(true);
      expect((await h.db.getPairingByDevice(deviceId))!.token_once).toBe(token);
      await newPairing(new Date());
      expect((await h.db.getPairingByDevice(deviceId))!.token_once).toBeNull();
    });

    it('claim attempts are limited per mosque: 10 failures in 15 minutes, then rate_limited', async () => {
      // A day ahead so the failures of the other tests (made "now") are outside the window.
      const base = new Date(Date.now() + 24 * 60 * MIN);
      const m = h.otherMosqueId;
      const { code } = await newPairing(base);
      const token = newToken();
      for (let i = 0; i < 10; i++) {
        expect(await h.db.claimPairing('ZZZZZZ', m, null, hashToken(token), token, new Date(base.getTime() + i * 1000), null))
          .toEqual({ ok: false, reason: 'not_found' });
      }
      const at = new Date(base.getTime() + 11_000);
      // Even the right code is refused now, without being checked or used up.
      expect(await h.db.claimPairing(code, m, null, hashToken(token), token, at)).toEqual({ ok: false, reason: 'rate_limited' });
      // Other mosques are not affected.
      expect(await h.db.claimPairing('ZZZZZZ', h.mosqueId, null, hashToken(token), token, at)).toEqual({ ok: false, reason: 'not_found' });
      // Rate-limited calls do not extend the window: 15 minutes after the failures it works.
      const later = new Date(base.getTime() + 15 * MIN + 10_000);
      const fresh = await newPairing(later);
      expect(await h.db.claimPairing(fresh.code, m, null, hashToken(token), token, later)).toEqual({ ok: true, deviceId: fresh.deviceId });
    });
  });
}
