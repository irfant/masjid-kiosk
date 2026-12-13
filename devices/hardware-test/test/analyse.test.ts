import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM modules without types
import { analyse } from '../analyse.mjs';
// @ts-expect-error plain ESM modules without types
import { HEADER, makeLog } from './make-log.mjs';

describe('analyse', () => {
  it('passes healthy log', () => {
    const r = analyse(makeLog());
    expect(r.failures).toEqual([]);
    expect(r.pass).toBe(true);
    expect(r.oomEvents).toBe(0);
    expect(r.minAvailableMB).toBeGreaterThanOrEqual(100);
    expect(r.rendererGrowthPct24h).toBeLessThan(20);
    expect(r.periods).toBe(7);
    expect(r.hours).toBe(168);
  });

  it('fails low memory', () => {
    const r = analyse(makeLog({ lowAvailKb: 80 * 1024 - 1000 }));
    expect(r.minAvailableMB).toBeLessThan(100);
    expect(r.pass).toBe(false);
  });

  it('fails renderer growth', () => {
    const r = analyse(makeLog({ growth: 0.35 }));
    expect(r.rendererGrowthPct24h).toBeGreaterThan(30);
    expect(r.pass).toBe(false);
  });

  it('growth of exactly the limit fails (strictly below 20%)', () => {
    const csv = HEADER + '2026-03-01T01:00:00+0700,300000,0,100000,0,50,0\n2026-03-01T20:00:00+0700,300000,0,120000,0,50,0\n';
    const r = analyse(csv);
    expect(r.rendererGrowthPct24h).toBe(20);
    expect(r.failures.join()).toContain('renderer grew');
  });

  it('fails on any oom event and sums the column', () => {
    const r = analyse(makeLog({ oomAt: 50 }));
    expect(r.oomEvents).toBe(1);
    expect(r.pass).toBe(false);
  });

  it('single row fails: nothing was measured', () => {
    const csv = HEADER + '2026-03-01T01:00:00+0700,300000,0,100000,0,50,0\n';
    const r = analyse(csv);
    expect(r.pass).toBe(false);
    expect(r.failures.join()).toContain('covers');
  });

  it('fails when no nightly restart is found', () => {
    const r = analyse(makeLog({ skipRestartWindow: true }));
    expect(r.periods).toBe(0);
    expect(r.pass).toBe(false);
    expect(r.failures.join()).toContain('nightly restart window');
  });

  it('fails short log', () => {
    const r = analyse(makeLog({ days: 3 }));
    expect(r.pass).toBe(false);
    expect(r.failures.join()).toContain('log covers');
  });

  it('fails on gap', () => {
    const r = analyse(makeLog({ gap: true }));
    expect(r.maxGapMin).toBeGreaterThan(10);
    expect(r.pass).toBe(false);
    expect(r.failures.join()).toContain('gap of');
  });

  it('fails when renderer column is zero', () => {
    const r = analyse(makeLog({ rendererZero: true }));
    expect(r.pass).toBe(false);
    expect(r.failures.join()).toContain('renderer RSS present');
  });

  it('fails when restart did not lower RSS', () => {
    const r = analyse(makeLog({ restart: false }));
    expect(r.failedRestarts).toBeGreaterThan(0);
    expect(r.pass).toBe(false);
    expect(r.failures.join()).toContain('did not drop');
  });

  it('player threshold is strictly above 60 MB', () => {
    const player = { minAvailableMB: 60, minAvailableStrict: true };
    expect(analyse(makeLog({ availKb: 60 * 1024 }), player).failures.join()).toContain('above 60');
    expect(analyse(makeLog({ availKb: 60 * 1024 + 1024 }), player).pass).toBe(true);
    expect(analyse(makeLog({ availKb: 100 * 1024 })).pass).toBe(true); // hub: >= 100 MB
  });

  it('a garbled oom field makes the row malformed, not 0', () => {
    const r = analyse(HEADER + '2026-03-01T01:00:00+0700,300000,0,100000,0,50,x\n2026-03-01T01:01:00+0700,300000,0,100000,0,50\n');
    expect(r.rows).toBe(0);
    expect(r.skippedLines).toBe(2);
  });

  it('ignores a partial first day that has no nightly restart sample', () => {
    const csv = HEADER +
      '2026-03-01T15:00:00+0700,300000,0,200000,0,50,0\n' +
      '2026-03-01T23:00:00+0700,300000,0,400000,0,50,0\n' +
      '2026-03-02T01:00:00+0700,300000,0,300000,0,50,0\n' +
      '2026-03-02T20:00:00+0700,300000,0,310000,0,50,0\n';
    const r = analyse(csv);
    expect(r.periods).toBe(1);
    expect(r.rendererGrowthPct24h).toBeCloseTo(3.33, 1);
    expect(r.failedRestarts).toBe(0);
  });

  it('does not use a renderer-less row as baseline and skips malformed lines', () => {
    const csv = HEADER + 'garbage\n' +
      '2026-03-01T01:00:00+0700,300000,0,0,0,50,0\n' +
      '2026-03-01T01:02:00+0700,300000,0,250000,0,50,0\n' +
      '2026-03-01T20:00:00+0700,300000,0,260000,0,50,0\n';
    const r = analyse(csv);
    expect(r.rendererGrowthPct24h).toBeCloseTo(4, 5);
    expect(r.skippedLines).toBe(1);
  });
});
