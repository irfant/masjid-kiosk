// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { renderClasses } from '../src/views/classes';
import { renderAgenda } from '../src/views/agenda';
import { sample } from './fixture';

const cls = (day: number, id: string) => ({ day, slot: { id: 'Ba’da Isya', en: 'After Isha' }, title: { id, en: id }, teacher: 'Ust. X' });

describe('classes view', () => {
  it('groups by day starting today', () => {
    // Tuesday in Jakarta. Days with no class are left out; the week wraps after Saturday.
    const now = new Date('2026-11-24T05:00:00Z');
    const s = sample((j) => (j.content.classes = [cls(1, 'Senin A'), cls(3, 'Rabu A'), cls(2, 'Selasa A'), cls(3, 'Rabu B')]));
    const el = renderClasses(s, now, 'id', 'trusted');
    const heads = [...el.querySelectorAll('h3')].map((h) => h.textContent);
    expect(heads).toHaveLength(3);
    expect(heads[0]).toMatch(/^Selasa/);
    expect(heads[0]).toMatch(/Hari ini/);
    expect(heads[1]).toBe('Rabu');
    expect(heads[2]).toBe('Senin');
    const wed = el.querySelectorAll('section')[1]!;
    expect(wed.querySelectorAll('li')).toHaveLength(2);
    expect(wed.textContent).toContain('Ba’da Isya');
    expect(wed.textContent).toContain('Ust. X');
  });

  it('uses the mosque time zone for "today" and English names in English', () => {
    // 20:00 UTC on Tuesday is already Wednesday 03:00 in Jakarta.
    const now = new Date('2026-11-24T20:00:00Z');
    const s = sample((j) => (j.content.classes = [cls(2, 'T'), cls(3, 'W')]));
    const heads = [...renderClasses(s, now, 'en', 'trusted').querySelectorAll('h3')].map((h) => h.textContent);
    expect(heads[0]).toMatch(/^Wednesday/);
    expect(heads[1]).toBe('Tuesday');
  });

  it('no "Hari ini" when the clock is untrusted', () => {
    const now = new Date('2026-11-24T05:00:00Z');
    const s = sample((j) => (j.content.classes = [cls(1, 'Senin A'), cls(3, 'Rabu A'), cls(2, 'Selasa A')]));
    for (const clock of ['untrusted', 'pending'] as const) {
      const el = renderClasses(s, now, 'id', clock);
      expect(el.textContent).not.toContain('Hari ini');
      // no "starting today": the week is in fixed order, Monday first
      expect([...el.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Senin', 'Selasa', 'Rabu']);
    }
  });

  it('puts the slot apart from the title', () => {
    const s = sample((j) => (j.content.classes = [cls(2, 'Selasa A')]));
    const li = renderClasses(s, new Date('2026-11-24T05:00:00Z'), 'id', 'trusted').querySelector('li')!;
    const slot = li.querySelector('.slot')!;
    expect(slot.contains(li.querySelector('b'))).toBe(false);
    expect(slot.textContent).toBe('Ba’da Isya');
  });

  it('says so when there are no classes', () => {
    const s = sample((j) => (j.content.classes = []));
    expect(renderClasses(s, new Date(), 'id', 'trusted').textContent).toContain('Belum ada jadwal kajian');
  });
});

describe('agenda view', () => {
  it('lists every upcoming event, soonest first, and drops past ones', () => {
    const ev = (start: string, t: string) => ({ start, title: { id: t, en: t }, place: { id: 'Aula', en: 'Hall' } });
    const s = sample((j) => (j.content.events = [ev('2026-12-20T08:00:00+07:00', 'D'), ev('2026-11-01T08:00:00+07:00', 'Lalu'), ev('2026-12-01T08:00:00+07:00', 'A'), ev('2026-12-02T08:00:00+07:00', 'B'), ev('2026-12-03T08:00:00+07:00', 'C')]));
    const items = [...renderAgenda(s, new Date('2026-11-22T05:00:00Z'), 'id', 'trusted').querySelectorAll('li')].map((l) => l.textContent ?? '');
    expect(items).toHaveLength(4);
    expect(items.map((x) => x.match(/[A-D]\b/)?.[0])).toEqual(['A', 'B', 'C', 'D']);
    expect(items.join()).not.toContain('Lalu');
  });

  it('drops the weekday label when the clock is untrusted', () => {
    const s = sample((j) => (j.content.events = [{ start: '2026-12-06T08:00:00+07:00', title: { id: 'A', en: 'A' }, place: { id: 'Aula', en: 'Hall' } }]));
    const now = new Date('2026-11-22T05:00:00Z');
    expect(renderAgenda(s, now, 'id', 'trusted').textContent).toContain('Min');
    expect(renderAgenda(s, now, 'id', 'untrusted').textContent).not.toMatch(/Min|Sen|Sel/);
  });
});
