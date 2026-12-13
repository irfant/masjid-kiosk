'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { formatDate } from '@/lib/format';
import { changeMemberRole, inviteMember, removeMember } from '@/lib/members/actions';
import type { MemberItem } from '@/lib/members/data';
import { ActionToast, type Notice } from './action-toast';
import { ConfirmPanel, focusLater } from './confirm-panel';
import { Field, SectionCard } from './form-bits';

type Role = 'owner' | 'editor';
type Props = { lang: Lang; mosqueId: string; tz: string; members: MemberItem[]; selfId: string };

const failed = (): Notice => ({ ok: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });

/** The Anggota page body (owners and platform admins only): members with their roles, and invitations. */
export function MembersManager({ lang, mosqueId, tz, members, selfId }: Props) {
  const t = getT(lang);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('editor');

  function run(fn: () => Promise<Notice>, after: () => void = () => {}) {
    start(async () => {
      try {
        const r = await fn();
        setNotice(r);
        if (r.ok) {
          after();
          router.refresh();
        } else {
          setRoles({}); // show the stored roles again (e.g. the last owner stays owner)
          if (confirming) {
            focusLater(`remove-${confirming}`);
            setConfirming(null);
          }
        }
      } catch {
        setNotice(failed());
      }
    });
  }

  return (
    <div className="grid gap-6 lg:gap-8">
      <SectionCard id="members-title" title={t('anggota.listTitle')}>
        <ul aria-label={t('anggota.list')} className="divide-y divide-line border-y border-line">
          {members.map((m) => {
            const chosen = roles[m.userId] ?? m.role;
            const rowId = `member-${m.userId}`;
            return (
              <li key={m.userId} data-member-email={m.email} className="py-4">
                <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <p id={rowId} className="font-semibold [overflow-wrap:anywhere]">
                      {m.email}
                      {m.userId === selfId && <span className="ml-2 rounded-full bg-chalk px-2 py-0.5 text-xs font-bold text-ink-muted ring-1 ring-line ring-inset">{t('anggota.you')}</span>}
                    </p>
                    <p className="text-sm text-ink-muted">
                      {t(`role.${m.role}`)} · {t('anggota.since', { when: formatDate(new Date(m.since), tz, lang) })}
                    </p>
                  </div>
                  <form
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(() => changeMemberRole({ mosqueId, userId: m.userId, role: chosen }));
                    }}
                  >
                    <div>
                      <label htmlFor={`role-${m.userId}`} className="sr-only">
                        {t('anggota.roleOf', { email: m.email })}
                      </label>
                      <select
                        id={`role-${m.userId}`}
                        className="field"
                        value={chosen}
                        onChange={(e) => setRoles({ ...roles, [m.userId]: e.target.value as Role })}
                      >
                        <option value="owner">{t('role.owner')}</option>
                        <option value="editor">{t('role.editor')}</option>
                      </select>
                    </div>
                    <button type="submit" className="btn-secondary" disabled={pending || chosen === m.role} aria-describedby={rowId}>
                      {t('anggota.saveRole')}
                    </button>
                    <button id={`remove-${m.userId}`} type="button" className="btn-secondary" disabled={pending} aria-describedby={rowId} onClick={() => setConfirming(m.userId)}>
                      {t('anggota.remove')}
                    </button>
                  </form>
                </div>
                {confirming === m.userId && (
                  <ConfirmPanel
                    id={rowId}
                    title={t('anggota.removeTitle', { email: m.email })}
                    warn={t('anggota.removeWarn')}
                    confirmLabel={pending ? t('anggota.removing') : t('anggota.removeYes')}
                    cancelLabel={t('layar.cancel')}
                    pending={pending}
                    onConfirm={() =>
                      run(
                        () => removeMember({ mosqueId, userId: m.userId }),
                        () => {
                          setConfirming(null);
                          focusLater('members-title');
                        },
                      )
                    }
                    onCancel={() => {
                      setConfirming(null);
                      focusLater(`remove-${m.userId}`);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </SectionCard>

      <SectionCard id="invite-title" title={t('anggota.inviteTitle')} help={t('anggota.inviteHelp')}>
        <form
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-start"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => inviteMember({ mosqueId, email, role }), () => setEmail(''));
          }}
        >
          <Field id="f-invite-email" label={t('anggota.email')}>
            {(p) => <input {...p} className="field" type="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Field id="f-invite-role" label={t('anggota.role')} hint={t('anggota.roleHint')}>
            {(p) => (
              <select {...p} className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="editor">{t('role.editor')}</option>
                <option value="owner">{t('role.owner')}</option>
              </select>
            )}
          </Field>
          <button type="submit" className="btn-primary sm:mt-[1.625rem]" disabled={pending}>
            {pending ? t('anggota.inviting') : t('anggota.invite')}
          </button>
        </form>
      </SectionCard>

      <ActionToast result={notice} lang={lang} onClose={() => setNotice(null)} />
    </div>
  );
}
