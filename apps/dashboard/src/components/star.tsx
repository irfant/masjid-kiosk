import { useId } from 'react';

// The eight-point star of the TV design (apps/screen/src/pattern.ts), as the dashboard's mark.

const pt = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`;

function starPts(cx: number, cy: number, R: number, ri: number, n: number, rot: number): string {
  const pts: string[] = [];
  for (let k = 0; k < n * 2; k++) {
    const r = k % 2 ? ri : R;
    const a = ((rot + (k * 180) / n) * Math.PI) / 180;
    pts.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return pts.join(' ');
}

function polyPts(cx: number, cy: number, r: number, n: number, rot: number): string {
  const pts: string[] = [];
  for (let k = 0; k < n; k++) {
    const a = ((rot + (k * 360) / n) * Math.PI) / 180;
    pts.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return pts.join(' ');
}

const STAR = starPts(50, 50, 48, 36.7, 8, 0);
const OCT = polyPts(50, 50, 22, 8, 22.5);

/** The filled star mark. `className` sets size and colour (currentColor); the core uses `inner`. */
export function StarMark({ className = '', inner = 'var(--indigo-deep)' }: { className?: string; inner?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <polygon points={STAR} fill="currentColor" />
      <polygon points={OCT} fill="none" stroke={inner} strokeOpacity=".55" strokeWidth="3" />
      <circle cx="50" cy="50" r="8" fill={inner} fillOpacity=".55" />
    </svg>
  );
}

/** Star-and-cross lattice in thin lines (currentColor), filling its positioned parent. */
export function StarPattern({ size = 132, opacity = 0.1, className = '' }: { size?: number; opacity?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  const R = size * 0.35;
  const centers = [[0, 0], [size, 0], [size / 2, size / 2], [0, size], [size, size]] as const;
  return (
    <svg className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`sp${id}`} width={size} height={size} patternUnits="userSpaceOnUse">
          <g fill="none" stroke="currentColor" strokeWidth="1.4">
            {centers.map(([x, y]) => (
              <g key={`${x}-${y}`}>
                <polygon points={starPts(x, y, R, R * 0.765, 8, 0)} />
                <polygon points={polyPts(x, y, R * 0.42, 8, 22.5)} />
              </g>
            ))}
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#sp${id})`} opacity={opacity} />
    </svg>
  );
}
