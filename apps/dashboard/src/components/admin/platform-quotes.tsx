'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { deletePlatformQuote, savePlatformQuote } from '@/lib/admin/actions';
import { NEWS_TZ } from '@/lib/admin/news';
import { describeRow } from '@/lib/content/display';
import { emptyDraft, rowToDraft, type ContentRow, type Draft } from '@/lib/content/schema';
import type { AdminSaveResult, SaveResult } from '@/lib/save-result';
import { ActionToast, type Notice } from '../action-toast';
import { ContentForm } from '../content-form';
import { Icon } from '../icons';
import { ConfirmPanel, focusLater } from '../confirm-panel';

const failed = (): Notice => ({ ok: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });

/** Platform quotes: the content form of the mosque pages, saved as platform rows and republished to every mosque. */
export function PlatformQuotes({ lang, quotes }: { lang: Lang; quotes: ContentRow[] }) {
  const t = getT(lang);
  const router = useRouter();
  const [mode, setMode] = useState<{ row?: ContentRow } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, start] = useTransition();
  const addRef = useRef<HTMLButtonElement>(null);

  const finish = (r: AdminSaveResult) => {
    setNotice(r);
    if (r.ok) {
      setMode(null);
      setConfirming(null);
      router.refresh();
      setTimeout(() => addRef.current?.focus(), 0);
    }
  };

  /** ContentForm's save: the admin result goes to our own toast; the form only needs to know whether it was saved. */
  async function save(input: { id?: string; draft: Draft }): Promise<SaveResult> {
    const r = await savePlatformQuote(input);
    if (r.ok) {
      finish(r);
      return { ok: true, version: 0 };
    }
    return { ok: false, saved: false, issues: r.issues };
  }

  if (mode) {
    return (
      <>
        <ContentForm
          key={mode.row ? String(mode.row.id) : 'new'}
          table="quotes"
          lang={lang}
          mosqueId=""
          tz={NEWS_TZ}
          screens={[]}
          initial={mode.row ? rowToDraft('quotes', mode.row, NEWS_TZ) : emptyDraft('quotes', { tz: NEWS_TZ, screenKeys: [] })}
          editingId={mode.row ? String(mode.row.id) : undefined}
          onResult={() => {}}
          onCancel={() => setMode(null)}
          save={save}
        />
        <ActionToast result={notice} lang={lang} onClose={() => setNotice(null)} />
      </>
    );
  }

  return (
    <>
      <div className="mb-5">
        <button ref={addRef} type="button" className="btn-primary" onClick={() => setMode({})}>
          <Icon name="plus" className="size-5" />
          {t('admin.kutipan.add')}
        </button>
      </div>
      {quotes.length === 0 ? (
        <p className="max-w-3xl rounded-[1.25rem] border border-dashed border-line-strong bg-paper px-5 py-6 text-ink-muted">{t('admin.kutipan.empty')}</p>
      ) : (
        <ul aria-label={t('admin.kutipan.list')} className="grid max-w-3xl gap-3">
          {quotes.map((q) => {
            const id = String(q.id);
            const view = describeRow('quotes', q, { lang, tz: NEWS_TZ });
            const titleId = `q-${id}`;
            return (
              <li key={id} data-row-id={id} className="rounded-[1.25rem] border border-line bg-paper p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    {view.arabic && (
                      <p dir="rtl" lang="ar" className="mb-2 text-2xl leading-[1.9]">
                        {view.arabic}
                      </p>
                    )}
                    <p id={titleId} className="font-semibold [overflow-wrap:anywhere]">
                      {view.title}
                    </p>
                    {view.lines.map((l, i) => (
                      <p key={i} className="mt-0.5 text-sm text-ink-muted">
                        {l}
                      </p>
                    ))}
                    {q.active === false && <p className="mt-2.5"><span className="pill-muted">{t('content.notShown')}</span></p>}
                  </div>
                  {confirming !== id && (
                    <div className="flex flex-none gap-2">
                      <button type="button" className="btn-secondary" aria-describedby={titleId} onClick={() => setMode({ row: q })}>
                        {t('content.edit')}
                      </button>
                      <button id={`del-${id}`} type="button" className="btn-secondary" aria-describedby={titleId} onClick={() => setConfirming(id)}>
                        {t('content.delete')}
                      </button>
                    </div>
                  )}
                </div>
                {confirming === id && (
                  <ConfirmPanel
                    id={titleId}
                    title={t('content.deleteTitle', { name: view.title.length > 60 ? `${view.title.slice(0, 57)}…` : view.title })}
                    warn={t('admin.kutipan.deleteWarn')}
                    confirmLabel={pending ? t('content.deleting') : t('content.deleteYes')}
                    cancelLabel={t('content.cancel')}
                    pending={pending}
                    onConfirm={() =>
                          start(async () => {
                            try {
                              finish(await deletePlatformQuote({ id }));
                            } catch {
                              setNotice(failed());
                            }
                          })}
                    onCancel={() => {
                      setConfirming(null);
                      focusLater(`del-${id}`);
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
