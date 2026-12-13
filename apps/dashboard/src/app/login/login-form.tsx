'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { getT, type Lang } from '@/i18n';
import { Icon } from '@/components/icons';
import { signIn, type SignInState } from './actions';

export function LoginForm({ lang, next, linkFailed }: { lang: Lang; next: string; linkFailed: boolean }) {
  const t = getT(lang);
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, {});
  const message = state.error ? t(`login.${state.error}`) : linkFailed ? t('auth.linkFailed') : null;

  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-2">
        <label htmlFor="email" className="text-sm font-semibold">
          {t('login.email')}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          defaultValue={state.email}
          aria-invalid={state.error === 'invalid' || undefined}
          aria-describedby={message ? 'login-error' : undefined}
          className="field"
        />
      </div>
      <div className="grid gap-2">
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor="password" className="text-sm font-semibold">
            {t('login.password')}
          </label>
          <Link href="/login/lupa" className="link text-sm">
            {t('login.forgot')}
          </Link>
        </div>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={state.error === 'invalid' || undefined}
          aria-describedby={message ? 'login-error' : undefined}
          className="field"
        />
      </div>
      <div id="login-error" role="alert" className={message ? 'flex items-start gap-2.5 rounded-xl bg-danger-wash px-4 py-3 text-sm font-medium text-danger' : 'sr-only'}>
        {message && <Icon name="alert" className="mt-px size-5 flex-none" />}
        {message && (
          <span>
            {message}
            {!state.error && linkFailed && (
              <>
                {' '}
                <Link href="/login/lupa" className="font-bold underline underline-offset-2">
                  {t('auth.linkFailedAction')}
                </Link>
              </>
            )}
          </span>
        )}
      </div>
      <button type="submit" className="btn-primary w-full text-base" disabled={pending}>
        {pending ? t('login.submitting') : t('login.submit')}
      </button>
    </form>
  );
}
