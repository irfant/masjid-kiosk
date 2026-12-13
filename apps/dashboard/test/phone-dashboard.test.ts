import { describe, expect, it } from 'vitest';
import { checkAudioFile, formatDuration, parseAudioDraft } from '@/lib/audio/draft';
import { parseDeclaration } from '@/lib/media/declaration';
import { phonesOf } from '@/lib/screens/display';

const SHA = 'a'.repeat(64);
const MB = 1024 * 1024;

describe('phonesOf', () => {
  const NOW = new Date('2026-12-01T10:10:00Z');
  const hub = (at: string | null, phones: unknown, role = 'hub') => ({ role, last_heartbeat_at: at, health: { softwareVersion: '1', phones } });

  it("reads the count from the hub's latest heartbeat", () => {
    expect(phonesOf([hub('2026-12-01T10:00:00Z', 4)], NOW)).toBe(4);
    expect(phonesOf([hub('2026-12-01T09:50:00Z', 9), hub('2026-12-01T10:00:00Z', 2)], NOW)).toBe(2);
    expect(phonesOf([hub('2026-12-01T10:00:00Z', 0)], NOW)).toBe(0);
  });

  it('is null when the hub is offline (no heartbeat within 45 minutes)', () => {
    expect(phonesOf([hub('2026-12-01T09:25:00Z', 4)], NOW)).toBe(4); // 45 minutes: still online
    expect(phonesOf([hub('2026-12-01T09:24:00Z', 4)], NOW)).toBeNull();
  });

  it('is null when there is no hub, no heartbeat, or no valid count', () => {
    expect(phonesOf([], NOW)).toBeNull();
    expect(phonesOf([hub(null, 3)], NOW)).toBeNull();
    expect(phonesOf([hub('2026-12-01T10:00:00Z', 3, 'player')], NOW)).toBeNull();
    for (const bad of [undefined, null, '3', -1, 1.5, Number.NaN]) expect(phonesOf([hub('2026-12-01T10:00:00Z', bad)], NOW)).toBeNull();
    expect(phonesOf([{ role: 'hub', last_heartbeat_at: '2026-12-01T10:00:00Z', health: null }], NOW)).toBeNull();
  });
});

describe('recordings draft and file', () => {
  it('accepts a valid draft and trims it; a missing date is null', () => {
    const r = parseAudioDraft({ kind: 'class', title_id: '  Tafsir  ', title_en: '', speaker: ' Ust. A ', date: '' });
    expect(r).toEqual({ ok: true, row: { kind: 'class', title_id: 'Tafsir', title_en: '', speaker: 'Ust. A', date: null } });
  });

  it('names every field that is wrong', () => {
    const r = parseAudioDraft({ kind: 'video', title_id: '', title_en: 'x'.repeat(91), speaker: 'y'.repeat(91), date: '04-12-2026' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toEqual(['field.kind', 'field.title_id', 'field.title_en', 'field.speaker', 'field.date']);
  });

  it('accepts only mp3 and m4a up to 100 MB', () => {
    expect(checkAudioFile({ name: 'Kajian.MP3', size: 5 * MB })).toEqual({ ok: true, ext: 'mp3', contentType: 'audio/mpeg' });
    expect(checkAudioFile({ name: 'a.m4a', size: 100 * MB })).toEqual({ ok: true, ext: 'm4a', contentType: 'audio/mp4' });
    const big = checkAudioFile({ name: 'a.mp3', size: 100 * MB + 1 });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.message.id).toBe('Berkas terlalu besar. Ukuran paling besar 100 MB.');
    expect(checkAudioFile({ name: 'a.wav', size: 5 }).ok).toBe(false);
    expect(checkAudioFile({ name: 'a.mp3', size: 0 }).ok).toBe(false);
  });

  it('formats a length', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(0)).toBe('0:00');
  });
});

describe('parseDeclaration for audio and variants', () => {
  const base = { mosqueId: 'm', sha256: SHA, bytes: 10 };
  it('keeps variantOf only on a video mp4', () => {
    const v = '11111111-0009-4000-8000-0000000000aa';
    expect(parseDeclaration({ ...base, ext: 'mp4', kind: 'video', contentType: 'video/mp4', variantOf: v })).toMatchObject({ variantOf: v });
    expect(parseDeclaration({ ...base, ext: 'mp4', kind: 'video', contentType: 'video/mp4' })).toMatchObject({ variantOf: null });
    expect(parseDeclaration({ ...base, ext: 'mp3', kind: 'audio', contentType: 'audio/mpeg', variantOf: v })).toBeNull();
    expect(parseDeclaration({ ...base, ext: 'mp3', kind: 'audio', contentType: 'audio/mpeg' })).toMatchObject({ kind: 'audio', variantOf: null });
  });
});
