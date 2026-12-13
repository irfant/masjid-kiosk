/** Screen keys: what the TV's URL carries (`/tv?screen=<key>`) and announcements target. */
export const SCREEN_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * A key from a screen's name: lower case ASCII letters and digits joined by '-', at most 40
 * characters, unique among `taken` (a '-2', '-3', ... suffix). Accents are dropped; a name with
 * no usable letters becomes 'layar'.
 */
export function screenKeyFromName(name: string, taken: readonly string[]): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'layar';
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const key = `${base.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!used.has(key)) return key;
  }
}
