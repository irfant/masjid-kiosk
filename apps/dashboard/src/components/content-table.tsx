'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { deleteContent, setPlatformQuoteHidden } from '@/lib/content/actions';
import type { ScreenOption } from '@/lib/content/data';
import { describeRow, type ScreenNames } from '@/lib/content/display';
import { formatDateTime } from '@/lib/format';
import { emptyDraft, rowToDraft, type ContentRow, type ContentTable } from '@/lib/content/schema';
import type { Visibility } from '@/lib/content/visibility';
import type { SaveResult } from '@/lib/save-result';
import { ContentForm } from './content-form';
import { Icon } from './icons';
import { ConfirmPanel, focusLater } from './confirm-panel';
import { SaveToast } from './save-toast';

type Props = {
  table: ContentTable;
  lang: Lang;
  mosqueId: string;
  tz: string;
  screens: readonly ScreenOption[];
  rows: ContentRow[];
  /** Row id → whether the screens show it (computed on the server, with the snapshot's rules). */
  vis: Record<string, Visibility>;
  /** Quotes only: the platform's quotes and the ids this mosque hides. */
  platform?: { quotes: ContentRow[]; hiddenIds: string[] };
};

const UNKNOWN_ERROR = (): SaveResult => ({ ok: false, saved: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });

/**
 * The list of one content table with its add/edit form, delete confirmation and (quotes) the
 * platform quotes. Every change goes to the server actions, which publish to the screens.
 */
export function ContentSection({ table, lang, mosqueId, tz, screens, rows, vis, platform }: Props) {
  const t = getT(lang);
  const router = useRouter();
  const [mode, setMode] = useState<{ row?: ContentRow } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, start] = useTransition();
  const addRef = useRef<HTMLButtonElement>(null);
  const screenNames: ScreenNames = Object.fromEntries(screens.map((s) => [s.key, { id: s.name_id, en: s.name_en }]));

  const done = (r: SaveResult) => {
    setResult(r);
    if (r.ok || r.saved) {
      setMode(null);
      setConfirming(null);
      router.refresh();
      setTimeout(() => addRef.current?.focus(), 0);
    }
  };

  function remove(id: string) {
    start(async () => {
      try {
        done(await deleteContent(table, mosqueId, id));
      } catch {
        setResult(UNKNOWN_ERROR());
      }
    });
  }

  function toggleHidden(quoteId: string, hidden: boolean) {
    start(async () => {
      try {
        done(await setPlatformQuoteHidden(mosqueId, quoteId, hidden));
      } catch {
        setResult(UNKNOWN_ERROR());
      }
    });
  }

  if (mode) {
    return (
      <>
        <ContentForm
          key={mode.row ? String(mode.row.id) : 'new'}
          table={table}
          lang={lang}
          mosqueId={mosqueId}
          tz={tz}
          screens={screens}
          initial={mode.row ? rowToDraft(table, mode.row, tz) : emptyDraft(table, { tz, screenKeys: screens.map((s) => s.key) })}
          editingId={mode.row ? String(mode.row.id) : undefined}
          onResult={done}
          onCancel={() => setMode(null)}
        />
        <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
      </>
    );
  }

  return (
    <>
      <div className="mb-5">
        <button ref={addRef} type="button" className="btn-primary" onClick={() => setMode({})}>
          <Icon name="plus" className="size-5" />
          {t(`content.add.${table}`)}
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="max-w-3xl rounded-[1.25rem] border border-dashed border-line-strong bg-paper px-5 py-6 text-ink-muted">{t(`content.empty.${table}`)}</p>
      ) : (
        <ul aria-label={t(`content.listLabel.${table}`)} className="grid max-w-3xl gap-3">
          {rows.map((row) => {
            const id = String(row.id);
            const view = describeRow(table, row, { lang, tz, screens: screenNames });
            const v = vis[id];
            const titleId = `row-title-${id}`;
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
                    {v && !v.shown && v.reason === 'vis.announceNotYet' && (
                      <p className="mt-2.5">
                        <span className="pill-scheduled">{t('content.scheduled')}</span>
                        <span className="mt-1.5 block text-sm text-ink-muted">
                          {t(v.reason, { when: v.when ? formatDateTime(new Date(v.when), tz, lang) : '' })}
                        </span>
                      </p>
                    )}
                    {v && !v.shown && v.reason !== 'vis.announceNotYet' && (
                      <p className="mt-2.5">
                        <span className="pill-muted">{t('content.notShown')}</span>
                        <span className="mt-1.5 block text-sm text-ink-muted">{t('content.reason', { why: t(v.reason) })}</span>
                      </p>
                    )}
                  </div>
                  {confirming !== id && (
                    <div className="flex flex-none gap-2">
                      <button type="button" className="btn-secondary" aria-describedby={titleId} onClick={() => setMode({ row })}>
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
                    warn={t(`content.deleteWarn.${table}`)}
                    confirmLabel={pending ? t('content.deleting') : t('content.deleteYes')}
                    cancelLabel={t('content.cancel')}
                    pending={pending}
                    onConfirm={() => remove(id)}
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

      {platform && (
        <section aria-labelledby="platform-title" className="mt-10 max-w-3xl">
          <h2 id="platform-title" className="text-xl font-bold">
            {t('content.platform.title')}
          </h2>
          <p className="mt-1 text-ink-muted">{t('content.platform.intro')}</p>
          {platform.quotes.length === 0 ? (
            <p className="mt-4 text-ink-muted">{t('content.platform.empty')}</p>
          ) : (
            <ul aria-label={t('content.platform.list')} className="mt-4 grid gap-3">
              {platform.quotes.map((q) => {
                const id = String(q.id);
                const hidden = platform.hiddenIds.includes(id);
                const view = describeRow('quotes', q, { lang, tz });
                return (
                  <li key={id} data-row-id={id} data-hidden={hidden ? 'true' : 'false'} className="rounded-[1.25rem] border border-line bg-paper p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                      <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                        {view.arabic && (
                          <p dir="rtl" lang="ar" className="mb-2 text-2xl leading-[1.9]">
                            {view.arabic}
                          </p>
                        )}
                        <p id={`row-title-${id}`} className="font-semibold">
                          {view.title}
                        </p>
                        {view.lines.map((l, i) => (
                          <p key={i} className="mt-0.5 text-sm text-ink-muted">
                            {l}
                          </p>
                        ))}
                        {hidden && (
                          <p className="mt-2.5">
                            <span className="pill-muted">{t('content.notShown')}</span>
                            <span className="mt-1.5 block text-sm text-ink-muted">{t('content.reason', { why: t('vis.platformHidden') })}</span>
                          </p>
                        )}
                      </div>
                      <button type="button" className="btn-secondary flex-none" disabled={pending} aria-describedby={`row-title-${id}`} onClick={() => toggleHidden(id, !hidden)}>
                        {hidden ? t('content.platform.show') : t('content.platform.hide')}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
    </>
  );
}
