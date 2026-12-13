import type { ClockAssessment } from '@masjid/core';
import type { Config } from '../config';
import type { Logger, Placement } from './credentials';
import { Heartbeat } from './heartbeat';
import { parseNetwork, writeNetworkSettings } from './network';
import { PairingClient } from './pairing';
import { SyncWorker } from './sync';

/** The device API's 401 must come this many times in a row before the hub forgets its credentials. */
export const UNAUTHORIZED_STRIKES = 2;

/**
 * The device API's own 401 UNAUTHORIZED_STRIKES times in a row (no accepted call in between)
 * means the token was revoked: `revoked` runs (forget it and pair again). Once could be a hiccup;
 * a proxy's 401 never reaches this (sync and heartbeat check the body first).
 */
export function revocationGate(log: Logger, revoked: () => void): { onUnauthorized: () => void; onAuthorized: () => void } {
  let strikes = 0;
  return {
    onUnauthorized() {
      strikes++;
      if (strikes < UNAUTHORIZED_STRIKES) {
        log.warn('cloud refused this device once (401); credentials are kept unless the next call says so too');
        return;
      }
      strikes = 0;
      log.warn('cloud rejected this device (401) twice in a row: forgetting credentials and pairing again');
      revoked();
    },
    onAuthorized() {
      strikes = 0;
    },
  };
}

/** Wires pairing, sync and heartbeat together. Returns stop() (clears every timer). */
export function startCloud(deps: {
  /** The cloud part of the config only; the phone-page settings are not this module's business. */
  cfg: Omit<Config, 'phoneDir' | 'quranAudioDir' | 'quranReciter' | 'portalUrl' | 'leasesFile' | 'hubNames'> & { cloudUrl: string };
  softwareVersion: string;
  local: () => { version: number; mosqueId: string } | null;
  reloadSnapshot: () => void;
  clock: () => ClockAssessment;
  /** Phones on the hotspot (null = unknown), reported with each heartbeat. */
  phones?: () => Promise<number | null>;
  log: Logger;
}): { pairing: PairingClient; stop: () => void } {
  const { cfg, log } = deps;
  const pairing = new PairingClient({ cloudUrl: cfg.cloudUrl, dataDir: cfg.dataDir, softwareVersion: deps.softwareVersion, log });
  const { onUnauthorized, onAuthorized } = revocationGate(log, () => {
    sync.stop();
    heartbeat.stop();
    void pairing.reset();
  });
  const onPlacement = (p: Placement) => pairing.update(p);
  /** Valid hotspot settings go to <data>/network.json; an invalid answer leaves the last good file alone. */
  const onNetwork = async (raw: unknown): Promise<void> => {
    const n = parseNetwork(raw);
    if (!n) {
      log.warn('cloud sent hotspot settings that are not valid; keeping the current ones');
      return;
    }
    if (await writeNetworkSettings(cfg.dataDir, n)) log.info?.('hotspot settings updated');
  };
  const sync = new SyncWorker({
    cloudUrl: cfg.cloudUrl,
    dataDir: cfg.dataDir,
    creds: () => pairing.credentials(),
    local: deps.local,
    onSwapped: deps.reloadSnapshot,
    onUnauthorized,
    onAuthorized,
    onPlacement,
    onNetwork,
    intervalMs: cfg.syncIntervalS * 1000,
    log,
  });
  const heartbeat = new Heartbeat({
    cloudUrl: cfg.cloudUrl,
    dataDir: cfg.dataDir,
    softwareVersion: deps.softwareVersion,
    creds: () => pairing.credentials(),
    clock: deps.clock,
    lastSync: () => sync.status(),
    onUnauthorized,
    onAuthorized,
    onPlacement,
    onNetwork,
    ...(deps.phones ? { phones: deps.phones } : {}),
    intervalMs: cfg.heartbeatIntervalS * 1000,
    log,
  });
  void pairing.start(() => {
    sync.start();
    heartbeat.start();
  });
  return {
    pairing,
    stop: () => {
      pairing.stop();
      sync.stop();
      heartbeat.stop();
    },
  };
}
