import { PRAYER_KEYS, type DaySchedule } from '@masjid/core';

const ARC = { x0: 40, x1: 960, base: 285, amp: 250 };
/** Where the moon rests outside subuh..isya. */
const NIGHT = { x: 500, y: 60 };

function arcPt(f: number): [number, number] {
  return [ARC.x0 + (ARC.x1 - ARC.x0) * f, ARC.base - ARC.amp * Math.sin(Math.PI * f)];
}

/** Fraction of the way from subuh to isya. */
function arcF(day: DaySchedule, t: Date): number {
  const s = day.adhan.subuh.getTime();
  return (t.getTime() - s) / (day.adhan.isya.getTime() - s);
}

export function sunPosition(day: DaySchedule, now: Date): { x: number; y: number; night: boolean } {
  const f = arcF(day, now);
  if (f < 0 || f > 1) return { ...NIGHT, night: true };
  const [x, y] = arcPt(f);
  return { x, y, night: false };
}

export function markerPoint(day: DaySchedule, t: Date): [number, number] {
  return arcPt(arcF(day, t));
}

export function arcSvg(day: DaySchedule): string {
  const pts: string[] = [];
  for (let i = 0; i <= 60; i++) pts.push(arcPt(i / 60).map((v) => v.toFixed(1)).join(','));
  const mk = PRAYER_KEYS.map((k) => {
    const [x, y] = markerPoint(day, day.adhan[k]);
    return `<circle class="mk" data-p="${k}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9"/>`;
  }).join('');
  return `<svg class="arc" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><line class="hz" x1="0" y1="${ARC.base}" x2="1000" y2="${ARC.base}"/><polyline class="path" points="${pts.join(' ')}"/>${mk}<g class="sun"><circle class="halo" r="40"/><circle class="halo" r="27"/><circle class="core" r="17"/></g></svg>`;
}
