'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { deleteNews, saveNews } from '@/lib/admin/actions';
import type { NewsItem } from '@/lib/admin/data';
import { NEWS_MAX, NEWS_TZ, type NewsDraft } from '@/lib/admin/news';
import { localDt } from '@/lib/content/schema';
import { formatDateTime } from '@/lib/format';
import type { AdminSaveResult } from '@/lib/save-result';
import { ActionToast, type Notice } from '../action-toast';
import { Field } from '../form-bits';
import { Icon } from '../icons';
import { ConfirmPanel, focusLater } from '../confirm-panel';

const failed = (): Notice => ({ ok: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });
const EMPTY: NewsDraft = { text_id: '', text_en: '', from: '', until: '' };

/** Platform news: list, add/edit form (times in WIB) and delete with confirmation; every change republishes all mosques. */
export function NewsManager({ lang, news }: { lang: Lang; news: NewsItem[] }) {
  const t = getT(lang);
  const router = useRouter();
  const headingId = useId();
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [draft, setDraft] = useState<NewsDraft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, start] = useTransition();
  const addRef = useRef<HTMLButtonElement>(null);
  const when = (iso: string) => formatDateTime(new Date(iso), NEWS_TZ, lang);

  const finish = (r: AdminSaveResult) => {
    setNotice(r);
    if (r.ok) {
      setEditing(null);
      setConfirming(null);
      setErrors({});
      router.refresh();
      setTimeout(() => addRef.current?.focus(), 0);
    } else {
      setErrors(Object.fromEntries(r.issues.filter((i) => i.path.startsWith('field.')).map((i) => [`f-news-${i.path.slice(6)}`, i.message[lang]])));
    }
  };
  const run = (fn: () => Promise<AdminSaveResult>) =>
    start(async () => {
      try {
        finish(await fn());
      } catch {
        setNotice(failed());
      }
    });

  const open = (n?: NewsItem) => {
    setErrors({});
    setDraft(n ? { text_id: n.text_id, text_en: n.text_en, from: localDt(n.publish_from, NEWS_TZ), until: localDt(n.publish_until, NEWS_TZ) } : EMPTY);
    setEditing(n ? { id: n.id } : {});
  };

  if (editing) {
    const set = (k: keyof NewsDraft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [k]: e.target.value });
    return (
      <>
        <form
          noValidate
          aria-labelledby={headingId}
          className="max-w-3xl rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveNews({ ...(editing.id ? { id: editing.id } : {}), draft }));
          }}
        >
          <h2 id={headingId} className="text-xl font-bold">
            {editing.id ? t('admin.berita.editing') : t('admin.berita.new')}
          </h2>
          <div className="mt-5 grid gap-5">
            <Field id="f-news-text_id" label={t('admin.berita.text')} hint={t('admin.berita.textHint', { max: NEWS_MAX })} error={errors['f-news-text_id']}>
              {(p) => <input {...p} className="field" maxLength={NEWS_MAX} value={draft.text_id} onChange={set('text_id')} />}
            </Field>
            <Field id="f-news-text_en" label={t('admin.berita.textEn')} error={errors['f-news-text_en']}>
              {(p) => <input {...p} className="field" maxLength={NEWS_MAX} value={draft.text_en} onChange={set('text_en')} />}
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="f-news-from" label={t('admin.berita.from')} error={errors['f-news-from']}>
                {(p) => <input {...p} className="field num" type="datetime-local" value={draft.from} onChange={set('from')} />}
              </Field>
              <Field id="f-news-until" label={t('admin.berita.until')} error={errors['f-news-until']}>
                {(p) => <input {...p} className="field num" type="datetime-local" value={draft.until} onChange={set('until')} />}
              </Field>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? t('save.saving') : t('save.submit')}
            </button>
            <button type="button" className="btn-secondary" disabled={pending} onClick={() => setEditing(null)}>
              {t('content.cancel')}
            </button>
          </div>
        </form>
        <ActionToast result={notice} lang={lang} onClose={() => setNotice(null)} />
      </>
    );
  }

  return (
    <>
      <div className="mb-5">
        <button ref={addRef} type="button" className="btn-primary" onClick={() => open()}>
          <Icon name="plus" className="size-5" />
          {t('admin.berita.add')}
        </button>
      </div>
      {news.length === 0 ? (
        <p className="max-w-3xl rounded-[1.25rem] border border-dashed border-line-strong bg-paper px-5 py-6 text-ink-muted">{t('admin.berita.empty')}</p>
      ) : (
        <ul aria-label={t('admin.berita.list')} className="grid max-w-3xl gap-3">
          {news.map((n) => {
            const titleId = `n-${n.id}`;
            const text = (lang === 'en' && n.text_en) || n.text_id;
            return (
              <li key={n.id} data-row-id={n.id} className="rounded-[1.25rem] border border-line bg-paper p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <p id={titleId} className="font-semibold [overflow-wrap:anywhere]">
                      {text}
                    </p>
                    <p className="mt-0.5 text-sm text-ink-muted">
                      {!n.publish_from && !n.publish_until
                        ? t('admin.berita.always')
                        : [n.publish_from && t('admin.berita.fromLine', { when: when(n.publish_from) }), n.publish_until && t('admin.berita.untilLine', { when: when(n.publish_until) })].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {confirming !== n.id && (
                    <div className="flex flex-none gap-2">
                      <button type="button" className="btn-secondary" aria-describedby={titleId} onClick={() => open(n)}>
                        {t('content.edit')}
                      </button>
                      <button id={`del-${n.id}`} type="button" className="btn-secondary" aria-describedby={titleId} onClick={() => setConfirming(n.id)}>
                        {t('content.delete')}
                      </button>
                    </div>
                  )}
                </div>
                {confirming === n.id && (
                  <ConfirmPanel
                    id={titleId}
                    title={t('content.deleteTitle', { name: text.length > 60 ? `${text.slice(0, 57)}…` : text })}
                    warn={t('admin.berita.deleteWarn')}
                    confirmLabel={pending ? t('content.deleting') : t('content.deleteYes')}
                    cancelLabel={t('content.cancel')}
                    pending={pending}
                    onConfirm={() => run(() => deleteNews({ id: n.id }))}
                    onCancel={() => {
                      setConfirming(null);
                      focusLater(`del-${n.id}`);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ActionToast result={notice} lang={lang} onClose={() => setNotice(null)} />
    </>
  );
}
