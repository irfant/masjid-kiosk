// A small in-memory stand-in for a supabase-js client, enough for the server actions' queries:
// from(t).select/insert/update/delete with eq/is/in/order/limit/range, then maybeSingle()/single() or await.
// Like PostgREST, a select answers at most MAX_ROWS (1000) rows, whatever was asked.
// `guard` runs before every write and may return a Postgres-style error (RLS denials, triggers).

type Row = Record<string, unknown>;
export type PgError = { code: string; message: string };
export type Op = { table: string; kind: 'insert' | 'update' | 'delete' | 'select'; payload?: Row | Row[]; where: [string, unknown][] };

export const MAX_ROWS = 1000;

export class FakeSupabase {
  tables: Record<string, Row[]> = {};
  ops: Op[] = [];
  user: { id: string; email?: string } | null = null;
  admin = false;
  guard: (op: Op, rows: Row[]) => PgError | null = () => null;

  client() {
    return {
      auth: { getUser: async () => ({ data: { user: this.user }, error: null }) },
      rpc: async (fn: string) => (fn === 'is_platform_admin' ? { data: this.admin, error: null } : { data: null, error: { code: '42883', message: 'no fn' } }),
      from: (table: string) => this.query(table),
    };
  }

  private query(table: string) {
    const where: [string, unknown][] = [];
    let kind: Op['kind'] = 'select';
    let payload: Row | Row[] | undefined;
    let limit: number | null = null;
    let range: [number, number] | null = null;
    const orders: [string, boolean][] = [];
    const sorted = (rows: Row[]) => {
      const cmp = (a: unknown, b: unknown) => (a === b ? 0 : a === undefined || a === null ? 1 : b === undefined || b === null ? -1 : String(a) < String(b) ? -1 : 1);
      return [...rows].sort((x, y) => {
        for (const [c, asc] of orders) {
          const d = cmp(x[c], y[c]);
          if (d !== 0) return asc ? d : -d;
        }
        return 0;
      });
    };
    const match = (r: Row) =>
      where.every(([c, v]) => (Array.isArray(v) && c.startsWith('in:') ? v.includes(r[c.slice(3)]) : r[c] === v));
    const run = (): { data: unknown; error: PgError | null } => {
      const rows = (this.tables[table] ??= []);
      const op: Op = { table, kind, payload, where: [...where] };
      this.ops.push(op);
      if (kind === 'select') {
        let hit = sorted(rows.filter(match));
        if (range) hit = hit.slice(range[0], range[1] + 1);
        if (limit !== null) hit = hit.slice(0, limit);
        return { data: hit.slice(0, MAX_ROWS), error: null };
      }
      if (kind === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload!];
        const err = this.guard(op, list);
        if (err) return { data: null, error: err };
        const added = list.map((p) => ({ id: p.id ?? `id-${rows.length + 1}`, ...p }));
        rows.push(...added);
        return { data: added, error: null };
      }
      const hit = rows.filter(match);
      const err = this.guard(op, hit);
      if (err) return { data: null, error: err };
      if (kind === 'update') hit.forEach((r) => Object.assign(r, payload));
      else this.tables[table] = rows.filter((r) => !hit.includes(r));
      return { data: hit, error: null };
    };
    const q = {
      select: () => q,
      insert: (p: Row | Row[]) => ((kind = 'insert'), (payload = p), q),
      update: (p: Row) => ((kind = 'update'), (payload = p), q),
      delete: () => ((kind = 'delete'), q),
      eq: (c: string, v: unknown) => (where.push([c, v]), q),
      is: (c: string, v: unknown) => (where.push([c, v]), q),
      in: (c: string, v: unknown[]) => (where.push([`in:${c}`, v]), q),
      not: () => q,
      order: (c: string, o?: { ascending?: boolean }) => (orders.push([c, o?.ascending !== false]), q),
      limit: (n: number) => ((limit = n), q),
      range: (from: number, to: number) => ((range = [from, to]), q),
      maybeSingle: async () => {
        const r = run();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      },
      single: async () => {
        const r = run();
        const one = Array.isArray(r.data) ? r.data[0] : r.data;
        return { data: one ?? null, error: r.error ?? (one ? null : { code: 'PGRST116', message: 'no rows' }) };
      },
      then: (res: (v: unknown) => void, rej?: (e: unknown) => void) => {
        try {
          res(run());
        } catch (e) {
          rej?.(e);
        }
      },
    };
    return q;
  }
}
