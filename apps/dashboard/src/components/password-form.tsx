'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { getT, type Lang } from '@/i18n';
import { setPassword, type PasswordState } from '@/lib/account/actions';
import { checkPassword, PASSWORD_MIN } from '@/lib/account/password';
import { Field } from './form-bits';
import { Icon } from './icons';

/** New password twice. Checked here first (length, match), then again on the server. */
export function PasswordForm({ lang, email }: { lang: Lang; email: string }) {
  const t = getT(lang);
  const [state, action, pending] = useActionState<PasswordState, FormData>(setPassword, {});
  const [local, setLocal] = useState<string | null>(null);
  const error = local ?? (state.error ? t(`password.${state.error}`, { min: PASSWORD_MIN }) : null);

  if (state.ok) {
    return (
      <div role="status" className="max-w-xl rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6">
        <p className="flex items-start gap-2 font-semibold text-ok">
          <Icon name="check" className="mt-0.5 size-5 flex-none" />
          {t('password.saved')}
        </p>
        <Link href="/" className="link mt-4 inline-flex items-center gap-2">
          {t('password.toDashboard')}
          <Icon name="arrow" className="size-4" />
        </Link>
      </div>
    );
  }

  return (
    <form
      action={action}
      noValidate
      className="grid max-w-xl gap-5 rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6"
      onSubmit={(e) => {
        const f = new FormData(e.currentTarget);
        const p = checkPassword(String(f.get('password') ?? ''), String(f.get('confirm') ?? ''));
        setLocal(p ? t(`password.${p}`, { min: PASSWORD_MIN }) : null);
        if (p) e.preventDefault();
      }}
    >
      {/* lets password managers attach the new password to the right account */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field id="f-password" label={t('password.new')} hint={t('password.newHint', { min: PASSWORD_MIN })} error={error && error !== t('password.mismatch') ? error : undefined}>
        {(p) => <input {...p} name="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} className="field" />}
      </Field>
      <Field id="f-confirm" label={t('password.confirm')} error={error === t('password.mismatch') ? error : undefined}>
        {(p) => <input {...p} name="confirm" type="password" autoComplete="new-password" required className="field" />}
      </Field>
      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? t('password.saving') : t('password.submit')}
        </button>
      </div>
    </form>
  );
}
