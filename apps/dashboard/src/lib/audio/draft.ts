import type { LocalText } from '@masjid/core';
import { lm } from '@/i18n/local';
import type { Issue } from '@/lib/save-result';
import { MAX_AUDIO_BYTES } from '@/lib/media/limits';

// A recording as the Rekaman form edits it. Pure: the form and the save action share it.

export const AUDIO_KINDS = ['sermon', 'class', 'other'] as const;
export type AudioKind = (typeof AUDIO_KINDS)[number];

export const AUDIO_LIMITS = { title: 90, speaker: 90 } as const;

export type AudioDraft = {
  kind: string;
  title_id: string;
  title_en: string;
  speaker: string;
  /** YYYY-MM-DD, or '' for none. */
  date: string;
};

/** The columns of an `audio_items` row that the form sets. */
export type AudioRow = { kind: AudioKind; title_id: string; title_en: string; speaker: string; date: string | null };

export const emptyAudioDraft = (): AudioDraft => ({ kind: 'sermon', title_id: '', title_en: '', speaker: '', date: '' });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const isRealDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Checks an (untrusted) draft; issue paths are `field.<draft key>` so the form can point at the field. */
export function parseAudioDraft(input: unknown): { ok: true; row: AudioRow } | { ok: false; issues: Issue[] } {
  const d = isObj(input) ? input : {};
  const issues: Issue[] = [];
  const bad = (key: string, message: LocalText) => issues.push({ path: `field.${key}`, message });

  const kind = str(d.kind);
  if (!(AUDIO_KINDS as readonly string[]).includes(kind)) bad('kind', lm('rekaman.v.kind'));
  const titleId = str(d.title_id);
  if (titleId === '' || titleId.length > AUDIO_LIMITS.title) bad('title_id', lm('rekaman.v.title', { max: AUDIO_LIMITS.title }));
  const titleEn = str(d.title_en);
  if (titleEn.length > AUDIO_LIMITS.title) bad('title_en', lm('rekaman.v.titleEn', { max: AUDIO_LIMITS.title }));
  const speaker = str(d.speaker);
  if (speaker.length > AUDIO_LIMITS.speaker) bad('speaker', lm('rekaman.v.speaker', { max: AUDIO_LIMITS.speaker }));
  const date = str(d.date);
  if (date !== '' && !isRealDate(date)) bad('date', lm('rekaman.v.date'));

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, row: { kind: kind as AudioKind, title_id: titleId, title_en: titleEn, speaker, date: date === '' ? null : date } };
}

/** `mp3` or `m4a` from the file name; null for anything else. */
export function audioExtOf(name: string): 'mp3' | 'm4a' | null {
  const m = /\.(mp3|m4a)$/i.exec(name);
  return m ? (m[1]!.toLowerCase() as 'mp3' | 'm4a') : null;
}

export type AudioCheck = { ok: true; ext: 'mp3' | 'm4a'; contentType: 'audio/mpeg' | 'audio/mp4' } | { ok: false; message: LocalText };

/** Is this file acceptable as a recording? MP3 or M4A (by name), at most 100 MB. */
export function checkAudioFile(f: { name: string; size: number }): AudioCheck {
  const ext = audioExtOf(f.name);
  if (!ext) return { ok: false, message: lm('rekaman.err.type') };
  if (f.size > MAX_AUDIO_BYTES || f.size <= 0) return { ok: false, message: lm('rekaman.err.size', { mb: MAX_AUDIO_BYTES / (1024 * 1024) }) };
  return { ok: true, ext, contentType: ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4' };
}

/** 65 -> "1:05"; 3725 -> "1:02:05". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
