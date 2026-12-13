'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { createMosque } from '@/lib/admin/actions';
import { TIMEZONES } from '@/lib/profile-settings';
import { fieldIdForPath } from '@/lib/save-result';
import { ActionToast, type Notice } from '../action-toast';
import { Field } from '../form-bits';

const EMPTY = { name: '', place: '', lat: '', lng: '', timezone: 'Asia/Jakarta', ownerEmail: '' };
const failed = (): Notice => ({ ok: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });

/** Registers a new mosque and invites its owner (Admin Platform → Masjid). */
export function MosqueForm({ lang }: { lang: Lang }) {
  const t = getT(lang);
  const router = useRouter();
  const [v, setV] = useState(EMPTY);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });

  const errors: Record<string, string> = {};
  if (notice && !notice.ok) {
    for (const i of notice.issues) {
      const f = i.path === 'owner' ? 'f-owner' : fieldIdForPath(i.path);
      if (f && !(f in errors)) errors[f] = i.message[lang];
    }
  }

  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await createMosque(v);
            setNotice(r);
            if (r.ok) {
              setV(EMPTY);
              router.refresh();
            }
          } catch {
            setNotice(failed());
          }
        });
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="f-name" label={t('admin.masjid.name')} error={errors['f-name']}>
          {(p) => <input {...p} className="field" maxLength={120} value={v.name} onChange={set('name')} />}
        </Field>
        <Field id="f-place" label={t('admin.masjid.place')} error={errors['f-place']}>
          {(p) => <input {...p} className="field" maxLength={200} value={v.place} onChange={set('place')} />}
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field id="f-lat" label={t('admin.masjid.lat')} hint={t('admin.masjid.coordsHint')} error={errors['f-lat']}>
          {(p) => <input {...p} className="field num" inputMode="decimal" value={v.lat} onChange={set('lat')} />}
        </Field>
        <Field id="f-lng" label={t('admin.masjid.lng')} error={errors['f-lng']}>
          {(p) => <input {...p} className="field num" inputMode="decimal" value={v.lng} onChange={set('lng')} />}
        </Field>
        <Field id="f-tz" label={t('admin.masjid.tz')} error={errors['f-tz']}>
          {(p) => (
            <select {...p} className="field" value={v.timezone} onChange={set('timezone')}>
              {TIMEZONES.map((z) => (
                <option key={z.iana} value={z.iana}>
                  {z.abbr} ({z.iana})
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div className="max-w-xl">
        <Field id="f-owner" label={t('admin.masjid.owner')} hint={t('admin.masjid.ownerHint')} error={errors['f-owner']}>
          {(p) => <input {...p} className="field" type="email" autoComplete="off" value={v.ownerEmail} onChange={set('ownerEmail')} />}
        </Field>
      </div>
      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? t('admin.masjid.creating') : t('admin.masjid.create')}
        </button>
      </div>
      <ActionToast result={notice} lang={lang} onClose={() => setNotice(null)} />
    </form>
  );
}
