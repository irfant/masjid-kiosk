'use client';

import { useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { outsideIndonesia, TIMEZONES, type ProfileDraft } from '@/lib/profile-settings';
import type { SaveResult } from '@/lib/save-result';
import { saveProfile } from '@/lib/settings-actions';
import { Field, fieldErrors, SectionCard } from './form-bits';
import { SaveToast } from './save-toast';

type Props = { lang: Lang; mosqueId: string; initial: ProfileDraft; readOnly: boolean };

export function ProfileForm({ lang, mosqueId, initial, readOnly }: Props) {
  const t = getT(lang);
  const [draft, setDraft] = useState<ProfileDraft>(initial);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, start] = useTransition();
  const [geo, setGeo] = useState<'idle' | 'busy' | 'filled' | 'failed'>('idle');
  const errors = fieldErrors(result, lang);
  const set = (patch: Partial<ProfileDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const lat = Number(draft.lat);
  const lng = Number(draft.lng);
  const warnOutside = draft.lat.trim() !== '' && draft.lng.trim() !== '' && Number.isFinite(lat) && Number.isFinite(lng) && outsideIndonesia(lat, lng);

  function useDevice() {
    if (!('geolocation' in navigator)) return setGeo('failed');
    setGeo('busy');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        set({ lat: pos.coords.latitude.toFixed(5), lng: pos.coords.longitude.toFixed(5) });
        setGeo('filled');
      },
      () => setGeo('failed'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    start(async () => {
      try {
        setResult(await saveProfile({ mosqueId, profile: draft }));
      } catch {
        setResult({ ok: false, saved: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });
      }
    });
  }

  const ro = readOnly;
  return (
    <>
      <form onSubmit={submit} className="grid max-w-3xl gap-6" noValidate>
        <fieldset disabled={ro || pending} className="contents">
          <SectionCard id="identity-title" title={t('nav.profil')}>
            <div className="grid gap-5">
              <Field id="f-name" label={t('profil.name')} error={errors['f-name']}>
                {(p) => <input {...p} className="field" type="text" autoComplete="organization" maxLength={120} value={draft.name} onChange={(e) => set({ name: e.target.value })} />}
              </Field>
              <Field id="f-place" label={t('profil.place')} error={errors['f-place']}>
                {(p) => <input {...p} className="field" type="text" autoComplete="street-address" maxLength={200} value={draft.place} onChange={(e) => set({ place: e.target.value })} />}
              </Field>
            </div>
          </SectionCard>

          <SectionCard id="location-title" title={t('profil.locationTitle')} help={t('profil.locationHelp')}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="f-lat" label={t('profil.lat')} error={errors['f-lat']}>
                {(p) => <input {...p} className="field num" type="number" inputMode="decimal" step="any" min={-90} max={90} value={draft.lat} onChange={(e) => set({ lat: e.target.value })} />}
              </Field>
              <Field id="f-lng" label={t('profil.lng')} error={errors['f-lng']}>
                {(p) => <input {...p} className="field num" type="number" inputMode="decimal" step="any" min={-180} max={180} value={draft.lng} onChange={(e) => set({ lng: e.target.value })} />}
              </Field>
            </div>
            {warnOutside && (
              <p role="status" className="mt-4 rounded-xl bg-turmeric-wash px-4 py-3 font-medium text-soga">
                {t('profil.outside')}
              </p>
            )}
            {!ro && (
              <div className="mt-4">
                <button type="button" onClick={useDevice} disabled={geo === 'busy'} className="link min-h-11 text-left">
                  {geo === 'busy' ? t('profil.locating') : t('profil.useDevice')}
                </button>
                <p role="status" className={`text-sm ${geo === 'failed' ? 'font-semibold text-danger' : 'text-ink-muted'}`}>
                  {geo === 'failed' ? t('profil.locFail') : geo === 'filled' ? t('profil.locFilled') : ''}
                </p>
              </div>
            )}
          </SectionCard>

          <SectionCard id="tz-title" title={t('profil.tz')}>
            <div className="max-w-sm">
              <Field id="f-tz" label={t('profil.tz')} error={errors['f-tz']}>
                {(p) => (
                  <select {...p} className="field" value={draft.timezone} onChange={(e) => set({ timezone: e.target.value })}>
                    {!TIMEZONES.some((z) => z.iana === draft.timezone) && <option value="">{t('profil.tzChoose')}</option>}
                    {TIMEZONES.map((z) => (
                      <option key={z.iana} value={z.iana}>
                        {z.abbr} ({z.iana})
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
          </SectionCard>

          <SectionCard id="lang-title" title={t('profil.langTitle')}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="f-lang-primary" label={t('profil.langPrimary')}>
                {(p) => (
                  <select {...p} className="field" value={draft.langPrimary} onChange={(e) => set({ langPrimary: e.target.value })}>
                    <option value="id">{t('lang.id')}</option>
                    <option value="en">{t('lang.en')}</option>
                  </select>
                )}
              </Field>
              <Field id="f-lang-secondary" label={t('profil.langSecondary')} error={errors['f-lang-secondary']}>
                {(p) => (
                  <select {...p} className="field" value={draft.langSecondary} onChange={(e) => set({ langSecondary: e.target.value })}>
                    <option value="">{t('profil.langNone')}</option>
                    <option value="id" disabled={draft.langPrimary === 'id'}>{t('lang.id')}</option>
                    <option value="en" disabled={draft.langPrimary === 'en'}>{t('lang.en')}</option>
                  </select>
                )}
              </Field>
            </div>
          </SectionCard>
        </fieldset>

        {!ro && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? t('save.saving') : t('save.submit')}
            </button>
            <p className="text-sm text-ink-muted">{t('save.hint')}</p>
          </div>
        )}
      </form>
      <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
    </>
  );
}
