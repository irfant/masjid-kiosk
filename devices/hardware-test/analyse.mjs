#!/usr/bin/env node
// Analyses a memlog.sh CSV (ts,MemAvailable_kB,agent_rss_kB,renderer_rss_kB,swap_used_kB,cpu_temp_c,oom).
//
//   node analyse.mjs <mem.csv> [--player] [--min-available-mb 100] [--max-growth-pct 20]
//        [--min-hours 156] [--max-gap-min 10] [--min-periods 6]
//
// Hub: defaults (available >= 100 MB). Player: --player (available strictly above 60 MB).
// Prints the result as JSON; exit 0 = pass, 1 = fail (reasons in `failures`).
//
// "Renderer growth within 24 h": the renderer is restarted nightly at 01:00. For each day, compare
// its RSS just after the restart (the lowest non-zero reading in 01:00-01:10, so a sample taken a
// moment before the old process died does not count) with its highest RSS before the next restart.
// Days with no reading in that window (e.g. the partial first day of a log) are not evaluated.
// Any day above the limit fails the run.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULTS = {
  minAvailableMB: 100,
  minAvailableStrict: false, // hub: >= 100 MB; player: > 60 MB (see --player)
  maxGrowthPct: 20, // growth must be strictly below this
  restartHour: 1,
  baselineWindowMin: 10,
  minHours: 156, // 6.5 days of the 7-day soak
  maxGapMin: 10,
  minRendererCoveragePct: 95,
  minPeriods: 6,
};

const TS = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;

/** Parse the CSV text into rows. Header and malformed lines (including a garbled oom field) are skipped and counted. */
export function parseCsv(text) {
  const rows = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('ts,')) continue;
    const c = line.split(',');
    const m = TS.exec(c[0] ?? '');
    const nums = c.slice(1, 7).map((x) => (x === undefined || x === '' ? NaN : Number(x)));
    if (!m || c.length < 7 || nums.some(Number.isNaN) || !/^\d+$/.test(c[6].trim())) {
      skipped++;
      continue;
    }
    const [y, mo, d, h, mi] = m.slice(1).map(Number);
    rows.push({
      y, mo, d, h, mi,
      t: Date.UTC(y, mo - 1, d, h, mi), // local wall-clock minutes; offsets are constant within a soak
      avail: nums[0], agent: nums[1], renderer: nums[2], swap: nums[3],
      oom: Number(c[6]),
    });
  }
  rows.sort((p, q) => p.t - q.t);
  return { rows, skipped };
}

/**
 * Pass requires the run to have actually measured what it claims to (R21): enough coverage in time,
 * no gaps, a real renderer reading, nightly restarts found, and RSS dropping at each restart.
 * @param {string} csvText
 * @param {Partial<typeof DEFAULTS>} [opts]
 */
export function analyse(csvText, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { rows, skipped } = parseCsv(csvText);
  const failures = [];

  let minAvailableMB = rows.length ? Infinity : 0;
  let oomEvents = 0;
  let maxGapMin = 0;
  let rendererRows = 0;
  const maxima = new Map(); // period key -> max renderer RSS
  const baselines = new Map(); // period key -> lowest non-zero RSS 01:00-01:10

  rows.forEach((r, i) => {
    minAvailableMB = Math.min(minAvailableMB, r.avail / 1024);
    oomEvents += r.oom;
    if (i > 0) maxGapMin = Math.max(maxGapMin, (r.t - rows[i - 1].t) / 60000);
    if (r.renderer > 0) rendererRows++;
    // Shift back by the restart hour: 00:59 belongs to the previous day's period, 01:00 opens a new one.
    const key = new Date(Date.UTC(r.y, r.mo - 1, r.d, r.h - o.restartHour, r.mi)).toISOString().slice(0, 10);
    if (r.renderer > 0) maxima.set(key, Math.max(maxima.get(key) ?? 0, r.renderer));
    const sinceRestart = (r.h - o.restartHour) * 60 + r.mi;
    if (r.renderer > 0 && sinceRestart >= 0 && sinceRestart < o.baselineWindowMin) {
      baselines.set(key, Math.min(baselines.get(key) ?? Infinity, r.renderer));
    }
  });

  const hours = rows.length > 1 ? (rows[rows.length - 1].t - rows[0].t) / 3600000 : 0;
  const rendererCoveragePct = rows.length ? (rendererRows / rows.length) * 100 : 0;

  let rendererGrowthPct24h = 0;
  let failedRestarts = 0;
  const keys = [...baselines.keys()].sort();
  for (const key of keys) {
    const base = baselines.get(key);
    const max = Math.max(base, maxima.get(key) ?? base);
    rendererGrowthPct24h = Math.max(rendererGrowthPct24h, ((max - base) / base) * 100);
    // The restart must have lowered RSS compared with the end of the previous day (when we have one).
    const prev = new Date(Date.parse(key) - 86400000).toISOString().slice(0, 10);
    if (maxima.has(prev) && !(base < maxima.get(prev))) failedRestarts++;
  }
  rendererGrowthPct24h = Math.round(rendererGrowthPct24h * 100) / 100;
  minAvailableMB = Math.round(minAvailableMB * 10) / 10;
  const periods = baselines.size;

  if (rows.length === 0) failures.push('no valid rows in the log');
  const memOk = o.minAvailableStrict ? minAvailableMB > o.minAvailableMB : minAvailableMB >= o.minAvailableMB;
  if (rows.length && !memOk) {
    failures.push(`minimum available ${minAvailableMB} MB is not ${o.minAvailableStrict ? 'above' : 'at least'} ${o.minAvailableMB} MB`);
  }
  if (oomEvents > 0) failures.push(`${oomEvents} OOM kernel log line(s)`);
  if (rows.length && hours < o.minHours) failures.push(`log covers ${hours.toFixed(1)} h, need at least ${o.minHours} h`);
  if (maxGapMin > o.maxGapMin) failures.push(`gap of ${maxGapMin} min between samples, limit ${o.maxGapMin} min`);
  if (rows.length && rendererCoveragePct < o.minRendererCoveragePct) {
    failures.push(`renderer RSS present in ${rendererCoveragePct.toFixed(1)}% of rows, need ${o.minRendererCoveragePct}%`);
  }
  if (rows.length && periods < o.minPeriods) {
    failures.push(`found ${periods} nightly restart window(s) (01:00-01:10 with a renderer reading), need at least ${o.minPeriods}`);
  }
  if (failedRestarts > 0) failures.push(`renderer RSS did not drop at ${failedRestarts} nightly restart(s)`);
  if (rendererGrowthPct24h >= o.maxGrowthPct) {
    failures.push(`renderer grew ${rendererGrowthPct24h}% within a day, limit is below ${o.maxGrowthPct}%`);
  }

  return {
    minAvailableMB, oomEvents, rendererGrowthPct24h, pass: failures.length === 0,
    failures, periods, failedRestarts, hours: Math.round(hours * 10) / 10, maxGapMin,
    rendererCoveragePct: Math.round(rendererCoveragePct * 10) / 10,
    rows: rows.length, skippedLines: skipped,
  };
}

// --- CLI ----------------------------------------------------------------------------------------
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opts = {};
  let file;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--min-available-mb') opts.minAvailableMB = Number(args[++i]);
    else if (args[i] === '--player') Object.assign(opts, { minAvailableMB: 60, minAvailableStrict: true });
    else if (args[i] === '--max-growth-pct') opts.maxGrowthPct = Number(args[++i]);
    else if (args[i] === '--min-hours') opts.minHours = Number(args[++i]);
    else if (args[i] === '--max-gap-min') opts.maxGapMin = Number(args[++i]);
    else if (args[i] === '--min-periods') opts.minPeriods = Number(args[++i]);
    else if (args[i].startsWith('-')) { console.error(`unknown option ${args[i]}`); process.exit(2); }
    else file = args[i];
  }
  if (!file) {
    console.error('usage: analyse.mjs <mem.csv> [--player] [--min-available-mb 100] [--max-growth-pct 20] [--min-hours 156] [--max-gap-min 10] [--min-periods 6]');
    process.exit(2);
  }
  const result = analyse(readFileSync(file, 'utf8'), opts);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.pass ? 0 : 1);
}
