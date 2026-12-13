import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bounded, LIST_MAX, LIST_STEP, listLimit, nextLimit, pageNumber, readAllPages } from '@/lib/paging';
import { FakeSupabase, MAX_ROWS } from './stubs/fake-supabase';

// The database answers at most 1,000 rows per query (PostgREST max_rows; the fake does the same).
// Every list must still show the NEWEST rows and every mosque must stay reachable.

const A = '11111111-1111-4111-8111-111111111111';
const fake = new FakeSupabase();
let admin = true;
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fake.client() }));
vi.mock('@/lib/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/access')>()),
  requirePlatformAdmin: vi.fn(async () => ({ id: 'admin' })),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn(), notFound: vi.fn(), forbidden: vi.fn() }));

const at = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 60_000).toISOString();
const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

beforeEach(() => {
  admin = true;
  fake.admin = admin;
  fake.user = { id: 'u1' };
  fake.tables = {};
});

describe('list limits', () => {
  it('listLimit clamps ?n= to steps of 100 up to 500; nextLimit stops at the maximum', () => {
    expect(listLimit(undefined)).toBe(LIST_STEP);
    expect(listLimit('250')).toBe(300);
    expect(listLimit(['900'])).toBe(LIST_MAX);
    expect(listLimit('-5')).toBe(LIST_STEP);
    expect(listLimit('abc')).toBe(LIST_STEP);
    expect(nextLimit(100)).toBe(200);
    expect(nextLimit(LIST_MAX)).toBeNull();
    expect(bounded([1, 2, 3], 2)).toEqual({ rows: [1, 2], more: true });
    expect(bounded([1, 2], 2)).toEqual({ rows: [1, 2], more: false });
    expect(pageNumber('3')).toBe(3);
    expect(pageNumber('0')).toBe(1);
  });

  it('readAllPages reads past 1,000 rows', async () => {
    const all = Array.from({ length: 2345 }, (_, i) => i);
    const got = await readAllPages<number>('t', async (from, to) => ({ data: all.slice(from, Math.min(to + 1, from + MAX_ROWS)), error: null }));
    expect(got).toEqual(all);
  });
});

describe('dashboard lists behind more than 1,000 rows', () => {
  it('content: the newest announcements are listed, with "more" set', async () => {
    fake.tables.announcements = Array.from({ length: 1200 }, (_, i) => ({ id: id(i), mosque_id: A, text_id: `P${i}`, created_at: at(i) }));
    const { listContent } = await import('@/lib/content/data');
    const first = await listContent('announcements', A);
    expect(first.rows).toHaveLength(100);
    expect(first.rows[0]!.text_id).toBe('P1199');
    expect(first.more).toBe(true);
    const longer = await listContent('announcements', A, 500);
    expect(longer.rows.map((r) => r.text_id).slice(-1)).toEqual(['P700']);
    // A short list says nothing more.
    fake.tables.announcements = fake.tables.announcements.slice(0, 3);
    expect((await listContent('announcements', A)).more).toBe(false);
  });

  it('content: events newest first, so a new event is never the one left out', async () => {
    fake.tables.events = [
      ...Array.from({ length: 1100 }, (_, i) => ({ id: id(i), mosque_id: A, title_id: `Lama ${i}`, starts_at: at(i) })),
      { id: id(5000), mosque_id: A, title_id: 'Baru', starts_at: '2099-01-01T03:00:00.000Z' },
    ];
    const { listContent } = await import('@/lib/content/data');
    expect((await listContent('events', A)).rows[0]!.title_id).toBe('Baru');
  });

  it('admin news: newest first and bounded', async () => {
    fake.tables.news = Array.from({ length: 1100 }, (_, i) => ({ id: id(i), text_id: `B${i}`, created_at: at(i) }));
    const { listNews } = await import('@/lib/admin/data');
    const r = await listNews();
    expect(r.rows[0]!.text_id).toBe('B1099');
    expect(r.more).toBe(true);
  });

  it("an admin's mosque list holds every mosque, not just the first 1,000", async () => {
    fake.tables.mosque_members = [];
    fake.tables.mosques = Array.from({ length: 1203 }, (_, i) => ({ id: id(i), name: `Masjid ${String(i).padStart(4, '0')}` }));
    const { listAccessibleMosques } = await import('@/lib/access');
    const all = await listAccessibleMosques('u1', true);
    expect(all).toHaveLength(1203);
    expect(all.at(-1)!.name).toBe('Masjid 1202');
  });
});
