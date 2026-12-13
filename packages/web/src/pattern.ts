let pid = 0;

const pt = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`;

export function starPts(cx: number, cy: number, R: number, ri: number, n: number, rot: number): string {
  const pts: string[] = [];
  for (let k = 0; k < n * 2; k++) {
    const r = k % 2 ? ri : R;
    const a = ((rot + (k * 180) / n) * Math.PI) / 180;
    pts.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return pts.join(' ');
}

export function polyPts(cx: number, cy: number, r: number, n: number, rot: number): string {
  const pts: string[] = [];
  for (let k = 0; k < n; k++) {
    const a = ((rot + (k * 360) / n) * Math.PI) / 180;
    pts.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return pts.join(' ');
}

/** Star-and-cross (8-fold) or six-point star lattice, drawn as thin lines in currentColor. */
export function patternSvg(kind: 'star8' | 'hex6', size: number, opacity: number, strokeWidth = 1.6): string {
  const id = `pt${++pid}`;
  const w = size;
  let h = size;
  let body: string;
  if (kind === 'hex6') {
    h = size * Math.sqrt(3);
    const R = size * 0.3;
    const centers = [[0, 0], [w, 0], [w / 2, h / 2], [0, h], [w, h]] as const;
    body = centers
      .map(([x, y]) => `<polygon points="${starPts(x, y, R, R / Math.sqrt(3), 6, -90)}"/><polygon points="${polyPts(x, y, R * 1.42, 6, 0)}"/>`)
      .join('');
  } else {
    const R = size * 0.35;
    const centers = [[0, 0], [w, 0], [w / 2, h / 2], [0, h], [w, h]] as const;
    body = centers
      .map(([x, y]) => `<polygon points="${starPts(x, y, R, R * 0.765, 8, 0)}"/><polygon points="${polyPts(x, y, R * 0.42, 8, 22.5)}"/>`)
      .join('');
  }
  return `<svg class="pat" aria-hidden="true"><defs><pattern id="${id}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" patternUnits="userSpaceOnUse"><g fill="none" stroke="currentColor" stroke-width="${strokeWidth}">${body}</g></pattern></defs><rect width="100%" height="100%" fill="url(#${id})" opacity="${opacity}"/></svg>`;
}

/** Eight-point star that stands in until the mosque uploads a logo. */
export const STAR_LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><polygon points="${starPts(50, 50, 48, 36.7, 8, 0)}" fill="currentColor"/><polygon points="${polyPts(50, 50, 22, 8, 22.5)}" fill="none" stroke="var(--next-fg)" stroke-opacity=".55" stroke-width="3"/><circle cx="50" cy="50" r="8" fill="var(--next-fg)" fill-opacity=".55"/></svg>`;
