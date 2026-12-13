'use client';

import { useActionState } from 'react';
import { Icon } from '@/components/icons';
import { getT, type Lang } from '@/i18n';
import { requestPasswordReset, type ResetState } from '@/lib/account/actions';

export function ForgotForm({ lang }: { lang: Lang }) {
  const t = getT(lang);
  const [state, action, pending] = useActionState<ResetState, FormData>(requestPasswordReset, {});
  if (state.sent) {
    return (
      <p role="status" className="flex items-start gap-2.5 rounded-xl bg-ok-wash px-4 py-3 font-medium text-ok">
        <Icon name="check" className="mt-0.5 size-5 flex-none" />
        {t('forgot.sent')}
      </p>
    );
  }
  const message = state.error ? t(`forgot.${state.error}`) : null;
  return (
    <form action={action} noValidate className="grid gap-5">
      <div className="grid gap-2">
        <label htmlFor="forgot-email" className="text-sm font-semibold">
          {t('login.email')}
        </label>
        <input id="forgot-email" name="email" type="email" autoComplete="username" inputMode="email" required className="field" aria-describedby={message ? 'forgot-error' : undefined} aria-invalid={message ? true : undefined} />
      </div>
      <div id="forgot-error" role="alert" className={message ? 'rounded-xl bg-danger-wash px-4 py-3 text-sm font-medium text-danger' : 'sr-only'}>
        {message}
      </div>
      <button type="submit" className="btn-primary w-full text-base" disabled={pending}>
        {pending ? t('forgot.sending') : t('forgot.submit')}
      </button>
    </form>
  );
}
