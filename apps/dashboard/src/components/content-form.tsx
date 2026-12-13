'use client';

import { useId, useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { saveContent } from '@/lib/content/actions';
import type { ScreenOption } from '@/lib/content/data';
import { FIELDS, type FieldDef } from '@/lib/content/fields';
import { LIMITS, parseDraft, type ContentTable, type Draft } from '@/lib/content/schema';
import { tzLabel } from '@/lib/format';
import { fieldIdForPath, type SaveResult } from '@/lib/save-result';
import { BilingualField } from './bilingual-field';
import { Field, fieldErrors } from './form-bits';
import { ScreenTargets } from './screen-targets';

type Props = {
  table: ContentTable;
  lang: Lang;
  mosqueId: string;
  tz: string;
  screens: readonly ScreenOption[];
  initial: Draft;
  /** The id of the row being changed; absent for a new item. */
  editingId?: string;
  /** Called with a saved result (ok, or saved but not sent) and with every failure (for the toast). */
  onResult: (r: SaveResult) => void;
  onCancel: () => void;
  /** Where the draft goes; the mosque's content action by default (Admin Platform passes its own). */
  save?: (input: { id?: string; draft: Draft }) => Promise<SaveResult>;
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** `date` is a calendar date (YYYY-MM-DD); Friday is weekday 5. */
const isFriday = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).getUTCDay() === 5;

/**
 * One form for every content table, drawn from the table's field list. The draft is checked with
 * the same schema the server uses before anything is sent (so mistakes show up at once, next to
 * the field), and the server checks it again.
 */
export function ContentForm({ table, lang, mosqueId, tz, screens, initial, editingId, onResult, onCancel, save }: Props) {
  const t = getT(lang);
  const headingId = useId();
  const [draft, setDraft] = useState<Draft>(initial);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, start] = useTransition();
  const errors = fieldErrors(result, lang);
  const set = (patch: Draft) => setDraft((d) => ({ ...d, ...patch }));
  const hintVars = { tz: tzLabel(tz), max: LIMITS.announcement };

  function fail(r: SaveResult) {
    setResult(r);
    if (r.ok) return;
    const first = r.issues.map((i) => fieldIdForPath(i.path)).find((id) => id && document.getElementById(id));
    if (first) document.getElementById(first)?.focus();
    onResult(r);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const local = parseDraft(table, draft, { tz, screenKeys: screens.map((s) => s.key) });
    if (!local.ok) return fail({ ok: false, saved: false, issues: local.issues });
    start(async () => {
      try {
        const input = { ...(editingId ? { id: editingId } : {}), draft };
        const r = save ? await save(input) : await saveContent(table, mosqueId, input);
        if (r.ok || r.saved) onResult(r);
        else fail(r);
      } catch {
        fail({ ok: false, saved: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });
      }
    });
  }

  function render(f: FieldDef, i: number) {
    switch (f.type) {
      case 'bilingual':
        return (
          <BilingualField
            key={i}
            lang={lang}
            col={f.col}
            label={t(f.label)}
            max={f.max}
            multiline={f.multiline}
            hint={f.hint ? t(f.hint, hintVars) : undefined}
            draft={draft}
            errors={errors}
            onChange={(k, v) => set({ [k]: v })}
          />
        );
      case 'date':
        return (
          <div key={i} className="max-w-sm">
            <Field id={`f-${f.key}`} label={t(f.label)} hint={f.hint ? t(f.hint, hintVars) : undefined} error={errors[`f-${f.key}`]}>
              {(p) => <input {...p} className="field num" type="date" value={str(draft[f.key])} onChange={(e) => set({ [f.key]: e.target.value })} />}
            </Field>
            {table === 'sermons' && str(draft[f.key]) !== '' && !isFriday(str(draft[f.key])) && (
              <p role="status" className="mt-3 rounded-xl bg-turmeric-wash px-4 py-3 font-medium text-soga">
                {t('content.h.notFriday')}
              </p>
            )}
          </div>
        );
      case 'datetime':
        return (
          <div key={i} className="max-w-sm">
            <Field id={`f-${f.key}`} label={t(f.label)} hint={f.hint ? t(f.hint, hintVars) : undefined} error={errors[`f-${f.key}`]}>
              {(p) => <input {...p} className="field num" type="datetime-local" value={str(draft[f.key])} onChange={(e) => set({ [f.key]: e.target.value })} />}
            </Field>
          </div>
        );
      case 'text':
        return (
          <Field key={i} id={`f-${f.key}`} label={t(f.label)} hint={f.hint ? t(f.hint, hintVars) : undefined} error={errors[`f-${f.key}`]}>
            {(p) => <input {...p} className="field" type="text" autoComplete="off" maxLength={f.max} value={str(draft[f.key])} onChange={(e) => set({ [f.key]: e.target.value })} />}
          </Field>
        );
      case 'arabic':
        return (
          <Field key={i} id={`f-${f.key}`} label={t(f.label)} hint={f.hint ? t(f.hint, { ...hintVars, max: f.max }) : undefined} error={errors[`f-${f.key}`]}>
            {(p) => (
              <textarea
                {...p}
                dir="rtl"
                lang="ar"
                rows={3}
                maxLength={f.max}
                className="field font-arabic py-2.5 text-2xl leading-[1.9]"
                value={str(draft[f.key])}
                onChange={(e) => set({ [f.key]: e.target.value })}
              />
            )}
          </Field>
        );
      case 'day':
        return (
          <div key={i} className="max-w-sm">
            <Field id={`f-${f.key}`} label={t(f.label)} hint={f.hint ? t(f.hint, hintVars) : undefined} error={errors[`f-${f.key}`]}>
              {(p) => (
                <select {...p} className="field" value={str(draft[f.key])} onChange={(e) => set({ [f.key]: e.target.value })}>
                  {([1, 2, 3, 4, 5, 6, 0] as const).map((d) => (
                    <option key={d} value={String(d)}>
                      {t(`day.${d}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        );
      case 'kind':
        return (
          <div key={i} className="max-w-sm">
            <Field id={`f-${f.key}`} label={t(f.label)} error={errors[`f-${f.key}`]}>
              {(p) => (
                <select {...p} className="field" value={str(draft[f.key])} onChange={(e) => set({ [f.key]: e.target.value })}>
                  <option value="verse">{t('content.kind.verse')}</option>
                  <option value="hadith">{t('content.kind.hadith')}</option>
                </select>
              )}
            </Field>
          </div>
        );
      case 'switch':
        return (
          <div key={i}>
            <label className="flex min-h-11 items-center gap-3 font-semibold">
              <input
                id={`f-${f.key}`}
                type="checkbox"
                className="size-5 accent-indigo"
                checked={draft[f.key] !== false}
                aria-describedby={f.hint ? `f-${f.key}-hint` : undefined}
                onChange={(e) => set({ [f.key]: e.target.checked })}
              />
              {t(f.label)}
            </label>
            {f.hint && (
              <p id={`f-${f.key}-hint`} className="ml-8 text-sm text-ink-muted">
                {t(f.hint)}
              </p>
            )}
          </div>
        );
      case 'screens':
        return (
          <ScreenTargets
            key={i}
            lang={lang}
            screens={screens}
            allScreens={draft.allScreens !== false}
            selected={Array.isArray(draft.screens) ? (draft.screens as string[]) : []}
            error={errors['f-screens']}
            onChange={(n) => set(n)}
          />
        );
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby={headingId} className="max-w-3xl rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6">
      <h2 id={headingId} className="text-xl font-bold">
        {t(editingId ? `content.editing.${table}` : `content.new.${table}`)}
      </h2>
      <fieldset disabled={pending} className="mt-5 grid gap-5">
        {FIELDS[table].map(render)}
      </fieldset>
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? t('save.saving') : t('save.submit')}
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={pending}>
          {t('content.cancel')}
        </button>
      </div>
      <p className="mt-3 text-sm text-ink-muted">{t('save.hint')}</p>
    </form>
  );
}
