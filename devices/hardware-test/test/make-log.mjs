// Builds synthetic memlog CSVs for the tests (a real 7-day log is ~10k lines, so none is committed).
export const HEADER = 'ts,MemAvailable_kB,agent_rss_kB,renderer_rss_kB,swap_used_kB,cpu_temp_c,oom\n';

const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00+0700`;

/**
 * @param {{days?: number, stepMin?: number, growth?: number, availKb?: number, lowAvailKb?: number,
 *   restart?: boolean, skipRestartWindow?: boolean, rendererZero?: boolean, gap?: boolean, oomAt?: number}} o
 * Starts 2026-03-01 00:00 local. `growth` is the within-day renderer growth fraction.
 */
export function makeLog(o = {}) {
  const { days = 7, stepMin = 5, growth = 0.08, availKb = 300000, lowAvailKb, restart = true,
    skipRestartWindow = false, rendererZero = false, gap = false, oomAt } = o;
  const start = Date.UTC(2026, 2, 1, 0, 0);
  const end = start + days * 86400000;
  let out = HEADER;
  let n = 0;
  for (let t = start; t <= end; t += stepMin * 60000, n++) {
    const d = new Date(t);
    const minOfDay = d.getUTCHours() * 60 + d.getUTCMinutes();
    if (skipRestartWindow && minOfDay >= 60 && minOfDay < 75) continue;
    if (gap && t >= start + 2 * 86400000 + 12 * 3600000 && t < start + 2 * 86400000 + 12.7 * 3600000) continue;
    let renderer;
    if (rendererZero) renderer = 0;
    else if (restart) {
      const since = (((t - start) / 60000 - 60) % 1440 + 1440) % 1440; // minutes since the last 01:00
      renderer = Math.round(300000 * (1 + growth * (since / 1440)));
    } else renderer = Math.round(300000 * (1 + 0.03 * ((t - start) / 86400000))); // never restarts
    const avail = lowAvailKb !== undefined && n === 200 ? lowAvailKb : availKb;
    out += `${fmt(d)},${avail},90000,${renderer},20000,55.0,${oomAt === n ? 1 : 0}\n`;
  }
  return out;
}
