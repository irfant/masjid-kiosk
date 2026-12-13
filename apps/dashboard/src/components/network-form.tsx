'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import type { NetworkView } from '@/lib/settings-data';
import { saveNetwork } from '@/lib/settings-actions';
import type { ActionResult } from '@/lib/save-result';
import { ActionToast } from './action-toast';
import { ConfirmPanel, focusLater } from './confirm-panel';
import { Field, SectionCard } from './form-bits';

type Props = { lang: Lang; mosqueId: string; initial: NetworkView };

/**
 * The "Wi-Fi masjid" card of the Profil page (owners only). The saved password is never sent to
 * the page: only whether one exists. A new password is typed into an always-empty field, and
 * "Hapus kata sandi" (after a confirmation) makes the Wi-Fi open.
 */
export function NetworkForm({ lang, mosqueId, initial }: Props) {
  const t = getT(lang);
  const router = useRouter();
  const [ssid, setSsid] = useState(initial.ssid);
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<ActionResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const failed: ActionResult = { ok: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] };

  const errors: Record<string, string> = {};
  if (result && !result.ok) for (const i of result.issues) if (i.path === 'network.ssid' || i.path === 'network.password') errors[i.path === 'network.ssid' ? 'f-wifi-ssid' : 'f-wifi-password'] ??= i.message[lang];

  function run(input: { ssid: string; password?: string }, after: () => void) {
    start(async () => {
      try {
        const r = await saveNetwork(mosqueId, input);
        setResult(r);
        if (r.ok) {
          after();
          router.refresh();
        } else {
          const first = r.issues.map((i) => (i.path === 'network.password' ? 'f-wifi-password' : i.path === 'network.ssid' ? 'f-wifi-ssid' : null)).find(Boolean);
          if (first) document.getElementById(first)?.focus();
        }
      } catch {
        setResult(failed);
      }
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // a saved password stays unless a new one is typed; with none saved, empty means an open Wi-Fi
    const input = password !== '' || !initial.passwordSet ? { ssid, password } : { ssid };
    run(input, () => setPassword(''));
  }

  return (
    <>
      <form onSubmit={submit} noValidate className="mt-6 max-w-3xl">
        <SectionCard id="wifi-title" title={t('profil.wifi.title')} help={t('profil.wifi.help')}>
          <fieldset disabled={pending} className="grid gap-5">
            <Field id="f-wifi-ssid" label={t('profil.wifi.ssid')} hint={t('profil.wifi.ssidHint', { name: initial.defaultSsid })} error={errors['f-wifi-ssid']}>
              {(p) => (
                <input {...p} className="field" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={initial.defaultSsid} value={ssid} onChange={(e) => setSsid(e.target.value)} />
              )}
            </Field>

            {initial.passwordSet && (
              <div className="rounded-xl bg-ok-wash px-4 py-3 text-ok">
                <p className="font-semibold">{t('profil.wifi.saved')}</p>
                <p className="mt-0.5 text-sm">{t('profil.wifi.savedHint')}</p>
                {confirming ? (
                  <ConfirmPanel
                    id="wifi-clear"
                    className="mt-3"
                    title={t('profil.wifi.clearTitle')}
                    warn={t('profil.wifi.clearWarn')}
                    confirmLabel={pending ? t('content.deleting') : t('profil.wifi.clearYes')}
                    cancelLabel={t('content.cancel')}
                    pending={pending}
                    onConfirm={() =>
                      // only the password changes: an unsaved name edit is neither saved nor checked here
                      run({ ssid: initial.ssid, password: '' }, () => {
                        setConfirming(false);
                        focusLater('f-wifi-password');
                      })
                    }
                    onCancel={() => {
                      setConfirming(false);
                      focusLater('wifi-clear-btn');
                    }}
                  />
                ) : (
                  <button id="wifi-clear-btn" type="button" className="btn-secondary mt-2" onClick={() => setConfirming(true)}>
                    {t('profil.wifi.clear')}
                  </button>
                )}
              </div>
            )}

            <Field id="f-wifi-password" label={t(initial.passwordSet ? 'profil.wifi.passwordNew' : 'profil.wifi.password')} hint={t('profil.wifi.passwordHint')} error={errors['f-wifi-password']}>
              {(p) => (
                <input {...p} className="field" type="password" autoComplete="new-password" autoCapitalize="off" spellCheck={false} maxLength={63} value={password} onChange={(e) => setPassword(e.target.value)} />
              )}
            </Field>
          </fieldset>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? t('save.saving') : t('profil.wifi.save')}
            </button>
            <p className="text-sm text-ink-muted">{t('profil.wifi.hubNote')}</p>
          </div>
        </SectionCard>
      </form>
      <ActionToast result={result} lang={lang} onClose={() => setResult(null)} />
    </>
  );
}
