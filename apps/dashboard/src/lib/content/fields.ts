import type { MessageKey } from '@/i18n';
import { LIMITS, type ContentTable } from './schema';

// What each content form shows, in order. The forms render these generically; the schema
// (schema.ts) is what decides validity.

export type FieldDef =
  | { type: 'date'; key: string; label: MessageKey; hint?: MessageKey }
  | { type: 'datetime'; key: string; label: MessageKey; hint?: MessageKey }
  | { type: 'text'; key: string; label: MessageKey; max: number; hint?: MessageKey; autoComplete?: string }
  | { type: 'bilingual'; col: string; label: MessageKey; max: number; multiline?: boolean; hint?: MessageKey; required: boolean }
  | { type: 'day'; key: string; label: MessageKey; hint?: MessageKey }
  | { type: 'kind'; key: string; label: MessageKey }
  | { type: 'arabic'; key: string; label: MessageKey; max: number; hint?: MessageKey }
  | { type: 'switch'; key: string; label: MessageKey; hint?: MessageKey }
  | { type: 'screens'; key: string };

export const FIELDS: Record<ContentTable, readonly FieldDef[]> = {
  sermons: [
    { type: 'date', key: 'date', label: 'content.f.date', hint: 'content.h.sermonDate' },
    { type: 'bilingual', col: 'title', label: 'content.f.title', max: LIMITS.title, required: true },
    { type: 'text', key: 'khatib', label: 'content.f.khatib', max: LIMITS.person, hint: 'content.h.khatib' },
    { type: 'text', key: 'imam', label: 'content.f.imam', max: LIMITS.person },
  ],
  classes: [
    { type: 'day', key: 'day', label: 'content.f.day', hint: 'content.h.day' },
    { type: 'bilingual', col: 'slot', label: 'content.f.slot', max: LIMITS.slot, required: true, hint: 'content.h.slot' },
    { type: 'bilingual', col: 'title', label: 'content.f.title', max: LIMITS.title, required: true },
    { type: 'text', key: 'teacher', label: 'content.f.teacher', max: LIMITS.person },
    { type: 'switch', key: 'active', label: 'content.f.active', hint: 'content.h.active' },
  ],
  events: [
    { type: 'datetime', key: 'starts', label: 'content.f.starts', hint: 'content.h.starts' },
    { type: 'bilingual', col: 'title', label: 'content.f.title', max: LIMITS.title, required: true },
    { type: 'bilingual', col: 'place', label: 'content.f.place', max: LIMITS.place, required: false },
  ],
  announcements: [
    { type: 'bilingual', col: 'text', label: 'content.f.text', max: LIMITS.announcement, multiline: true, required: true, hint: 'content.h.annText' },
    { type: 'screens', key: 'screens' },
    { type: 'datetime', key: 'starts', label: 'content.f.annStarts' },
    { type: 'datetime', key: 'ends', label: 'content.f.annEnds', hint: 'content.h.annWindow' },
  ],
  quotes: [
    { type: 'kind', key: 'kind', label: 'content.f.kind' },
    { type: 'arabic', key: 'ar', label: 'content.f.ar', max: LIMITS.arabic, hint: 'content.h.ar' },
    { type: 'bilingual', col: 'text', label: 'content.f.translation', max: LIMITS.translation, multiline: true, required: true },
    { type: 'bilingual', col: 'ref', label: 'content.f.ref', max: LIMITS.reference, required: true, hint: 'content.h.ref' },
    { type: 'switch', key: 'active', label: 'content.f.active', hint: 'content.h.quoteActive' },
  ],
};
