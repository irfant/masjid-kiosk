export type View = 'home' | 'quran' | 'surah' | 'classes' | 'agenda' | 'audio' | 'gallery' | 'video' | 'about';
export type Route = { view: View; n?: number; a?: number };

const SIMPLE = new Set<View>(['quran', 'classes', 'agenda', 'audio', 'gallery', 'video', 'about']);
const HOME: Route = { view: 'home' };

const int = (s: string | undefined): number | null => (s !== undefined && /^\d{1,3}$/.test(s) ? Number(s) : null);

/** `#/quran/2/5` → surah 2, ayah 5. Anything unknown or malformed goes home. */
export function route(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [head, p1, p2, ...rest] = parts;
  if (!head) return HOME;
  if (rest.length) return HOME;
  if (head === 'quran' && p1 !== undefined) {
    const n = int(p1);
    if (n === null || n < 1 || n > 114) return HOME;
    if (p2 === undefined) return { view: 'surah', n };
    const a = int(p2);
    return a !== null && a >= 1 ? { view: 'surah', n, a } : HOME;
  }
  return SIMPLE.has(head as View) && p1 === undefined ? { view: head as View } : HOME;
}
