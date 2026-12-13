'use client';

import { PRAYER_KEYS, type PrayerKey } from '@masjid/core';
import { buildPreview } from '@/lib/prayer-preview';
import { prayerInput } from '@/lib/prayer-times';
import { useMemo, useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import {
  ADJUST_LIMIT, IQAMAH_KEYS, KEMENAG_MARGINS, mergeSettings, validatePrayerDraft, type IqamahKey, type PrayerDraft,
} from '@/lib/prayer-settings';
import type { MosqueForPrayer } from '@/lib/prayer-times';
import type { SaveResult } from '@/lib/save-result';
import { savePrayerSettings } from '@/lib/settings-actions';
import { Field, fieldErrors, SectionCard } from './form-bits';
import { PrayerPreview } from './prayer-preview';
import { SaveToast } from './save-toast';

type Props = {
  lang: Lang;
  mosqueId: string;
  mosque: MosqueForPrayer;
  /** The stored rows: the preview merges the form's values into them, as the server does. */
  stored: { prayer: unknown; quiet: unknown };
  initial: PrayerDraft;
  initialNow: number;
};

const margin = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;

export function PrayerSettingsForm({ lang, mosqueId, mosque, stored, initial, initialNow }: Props) {
  const t = getT(lang);
  const [draft, setDraft] = useState<PrayerDraft>(initial);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, start] = useTransition();
  const errors = fieldErrors(result, lang);

  // The same validation and merge as the server's, so the preview shows what would be published.
  const preview = useMemo(() => {
    const v = validatePrayerDraft(draft);
    if (!v.ok) return null;
    const m = mergeSettings(stored, v.value);
    return m.ok ? { row: m.row, hijriOffset: v.value.hijriOffset } : null;
  }, [draft, stored]);

  /** The iqamah (HH:MM) the screens show now, to pre-fill a row switched to a fixed time. */
  function currentIqamah(k: IqamahKey): string {
    const input = preview ? prayerInput(mosque, preview.row) : null;
    if (!input) return '';
    const days = buildPreview(input, new Date());
    // on a Friday the Dzuhur iqamah is the Jumu'ah time, so read the next day's row instead
    const day = k === 'dzuhur' && days.today.isFriday ? days.tomorrow : days.today;
    return day.rows.find((r) => r.key === k)?.iqamah ?? '';
  }

  const set = (patch: Partial<PrayerDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setIqamah = (k: IqamahKey, patch: Partial<PrayerDraft['iqamah'][IqamahKey]>) =>
    setDraft((d) => ({ ...d, iqamah: { ...d.iqamah, [k]: { ...d.iqamah[k], ...patch } } }));
  const setQuiet = (patch: Partial<PrayerDraft['quiet']>) => setDraft((d) => ({ ...d, quiet: { ...d.quiet, ...patch } }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      try {
        setResult(await savePrayerSettings({ mosqueId, draft }));
      } catch {
        setResult({ ok: false, saved: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });
      }
    });
  }

  const prayerName = (k: PrayerKey) => t(`prayer.${k}`);

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:items-start">
        <form onSubmit={submit} className="grid gap-6 lg:order-1" noValidate>
          <SectionCard id="adj-title" title={t('jadwal.adjTitle')} help={t('jadwal.adjHelp')}>
            <div className="grid gap-5 sm:grid-cols-2">
              {PRAYER_KEYS.map((k) => {
                const set_ = draft.adjustments[k] !== '';
                return (
                  <Field
                    key={k}
                    id={`f-adj-${k}`}
                    label={t('jadwal.adjLabel', { prayer: prayerName(k) })}
                    hint={t('jadwal.adjDefault', { margin: margin(KEMENAG_MARGINS[k]) })}
                    error={errors[`f-adj-${k}`]}
                  >
                    {(p) => (
                      <div className="flex items-center gap-2">
                        <input
                          {...p}
                          className="field num"
                          type="number"
                          inputMode="numeric"
                          step={1}
                          min={-ADJUST_LIMIT}
                          max={ADJUST_LIMIT}
                          placeholder={margin(KEMENAG_MARGINS[k])}
                          value={draft.adjustments[k]}
                          onChange={(e) => set({ adjustments: { ...draft.adjustments, [k]: e.target.value } })}
                        />
                        {set_ && (
                          <button
                            type="button"
                            onClick={() => set({ adjustments: { ...draft.adjustments, [k]: '' } })}
                            className="link min-h-12 flex-none px-1 text-sm"
                          >
                            {t('jadwal.adjReset')}
                          </button>
                        )}
                      </div>
                    )}
                  </Field>
                );
              })}
            </div>
          </SectionCard>

          <SectionCard id="iqamah-title" title={t('jadwal.iqamahTitle')} help={t('jadwal.iqamahHelp')}>
            <div className="grid gap-4">
              {IQAMAH_KEYS.map((k) => {
                const r = draft.iqamah[k];
                const label = t('jadwal.iqamahGroup', { prayer: prayerName(k) });
                return (
                  <fieldset key={k} className="min-w-0 rounded-xl border border-line px-4 pt-2 pb-4">
                    <legend className="px-1 font-bold">{label}</legend>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field id={`f-iqamah-${k}-mode`} label={t('jadwal.iqamahMode')}>
                        {(p) => (
                          <select {...p} className="field" value={r.mode} onChange={(e) => {
                              const fixed = e.target.value === 'fixed';
                              setIqamah(k, fixed ? { mode: 'fixed', time: r.time || currentIqamah(k) } : { mode: 'after' });
                            }}>
                            <option value="after">{t('jadwal.modeAfter')}</option>
                            <option value="fixed">{t('jadwal.modeFixed')}</option>
                          </select>
                        )}
                      </Field>
                      {r.mode === 'after' ? (
                        <Field id={`f-iqamah-${k}`} label={t('jadwal.iqamahMinutes')} error={errors[`f-iqamah-${k}`]}>
                          {(p) => (
                            <input
                              {...p}
                              className="field num"
                              type="number"
                              inputMode="numeric"
                              step={1}
                              min={0}
                              max={120}
                              value={r.minutes}
                              onChange={(e) => setIqamah(k, { minutes: e.target.value })}
                            />
                          )}
                        </Field>
                      ) : (
                        <Field id={`f-iqamah-${k}`} label={t('jadwal.iqamahTime')} error={errors[`f-iqamah-${k}`]}>
                          {(p) => <input {...p} className="field num" type="time" value={r.time} onChange={(e) => setIqamah(k, { time: e.target.value })} />}
                        </Field>
                      )}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </SectionCard>

          <SectionCard id="jumuah-title" title={t('jadwal.jumuahTitle')}>
            <div className="max-w-xs">
              <Field id="f-jumuah" label={t('jadwal.jumuahLabel')} hint={t('jadwal.jumuahHelp')} error={errors['f-jumuah']}>
                {(p) => <input {...p} className="field num" type="time" value={draft.jumuah} onChange={(e) => set({ jumuah: e.target.value })} />}
              </Field>
            </div>
          </SectionCard>

          <SectionCard id="quiet-title" title={t('jadwal.quietTitle')} help={t('jadwal.quietHelp')}>
            <div className="grid gap-5 sm:grid-cols-3">
              {(
                [
                  ['daily', 'f-quiet-daily', 'jadwal.quietDaily'],
                  ['jumuah', 'f-quiet-jumuah', 'jadwal.quietJumuah'],
                  ['tarawih', 'f-quiet-tarawih', 'jadwal.quietTarawih'],
                ] as const
              ).map(([key, id, label]) => (
                <Field key={id} id={id} label={t(label)} error={errors[id]}>
                  {(p) => (
                    <input
                      {...p}
                      className="field num"
                      type="number"
                      inputMode="numeric"
                      step={1}
                      min={0}
                      max={180}
                      value={draft.quiet[key]}
                      onChange={(e) => setQuiet({ [key]: e.target.value })}
                    />
                  )}
                </Field>
              ))}
            </div>
          </SectionCard>

          <SectionCard id="hijri-title" title={t('jadwal.hijriTitle')}>
            <div className="max-w-sm">
              <Field id="f-hijri" label={t('jadwal.hijriLabel')} hint={t('jadwal.hijriHelp')} error={errors['f-hijri']}>
                {(p) => (
                  <select {...p} className="field" value={draft.hijriOffset} onChange={(e) => set({ hijriOffset: e.target.value })}>
                    <option value="-1">{t('jadwal.hijriMinus')}</option>
                    <option value="0">{t('jadwal.hijriZero')}</option>
                    <option value="1">{t('jadwal.hijriPlus')}</option>
                  </select>
                )}
              </Field>
            </div>
          </SectionCard>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? t('save.saving') : t('save.submit')}
            </button>
            <p className="text-sm text-ink-muted">{t('save.hint')}</p>
          </div>
        </form>

        <div className="lg:sticky lg:top-6 lg:order-2">
          <PrayerPreview lang={lang} mosque={mosque} settings={preview?.row ?? null} hijriOffset={preview?.hijriOffset ?? 0} initialNow={initialNow} />
        </div>
      </div>
      <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
    </>
  );
}
