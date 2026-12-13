const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * Cached Intl.DateTimeFormat. Building one is slow (milliseconds on a Pi) and the TV asks for
 * the same few, in the same zones, every second. The set of keys is small and fixed by the code.
 */
export function dtf(locale: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(opts)}`;
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(locale, opts)));
  return f;
}

/** A small least-recently-used cache. */
export class Lru<K, V> {
  private readonly m = new Map<K, V>();
  constructor(private readonly max: number) {}
  get(k: K, make: () => V): V {
    if (this.m.has(k)) {
      const v = this.m.get(k)!;
      this.m.delete(k);
      this.m.set(k, v);
      return v;
    }
    const v = make();
    this.m.set(k, v);
    if (this.m.size > this.max) this.m.delete(this.m.keys().next().value as K);
    return v;
  }
}
