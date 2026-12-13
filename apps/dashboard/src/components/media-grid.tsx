'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { deleteMedia, reorderMedia, setInRotation } from '@/lib/media/actions';
import type { MediaItem } from '@/lib/media/data';
import type { SaveResult } from '@/lib/save-result';
import { Icon } from './icons';
import { ConfirmPanel, focusLater } from './confirm-panel';
import { SaveToast } from './save-toast';

const UNKNOWN = (): SaveResult => ({ ok: false, saved: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });

/**
 * The mosque's photos and videos in screen order. Reordering works by dragging a card or with the
 * move up / move down buttons (the keyboard and screen reader way); the order is `sort`. Every
 * change goes to a server action that publishes to the screens.
 */
export function MediaGrid({ lang, mosqueId, items: initial }: { lang: Lang; mosqueId: string; items: MediaItem[] }) {
  const t = getT(lang);
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [announce, setAnnounce] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const focusAfter = useRef<{ id: string; dir: 'up' | 'down'; to: number } | null>(null);
  const root = useRef<HTMLUListElement>(null);

  // The server list is the truth: take it again after every refresh.
  useEffect(() => setItems(initial), [initial]);

  // After a move, keep the focus on the same card's button (or the other one when it became disabled).
  useEffect(() => {
    const f = focusAfter.current;
    if (!f) return;
    focusAfter.current = null;
    const li = root.current?.querySelector<HTMLElement>(`li[data-media-id="${f.id}"]`);
    const want = li?.querySelector<HTMLButtonElement>(`button[data-move="${f.dir}"]`);
    const other = li?.querySelector<HTMLButtonElement>(`button[data-move="${f.dir === 'up' ? 'down' : 'up'}"]`);
    // at the end of the list the button that moved it further is inert: continue on the other one
    const atEnd = (f.dir === 'up' && f.to === 0) || (f.dir === 'down' && f.to === items.length - 1);
    (atEnd ? other : want)?.focus();
  }, [items]);

  // While a change is being saved, controls are aria-disabled (not disabled) so keyboard focus stays put.
  const busy = pending;

  const label = (m: MediaItem) => m.name || t('media.unnamed');

  function run(action: () => Promise<SaveResult>, revert: () => void, after?: () => void) {
    start(async () => {
      let r: SaveResult;
      try {
        r = await action();
      } catch {
        r = UNKNOWN();
      }
      setResult(r);
      if (!r.ok && !r.saved) revert();
      if (r.ok || r.saved) {
        setConfirming(null);
        router.refresh();
        after?.();
      }
    });
  }

  function moveTo(id: string, to: number, dir?: 'up' | 'down') {
    if (busy) return;
    const from = items.findIndex((m) => m.id === id);
    if (from < 0 || to < 0 || to >= items.length || to === from) return;
    const before = items;
    const next = [...items];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m!);
    setItems(next);
    if (dir) focusAfter.current = { id, dir, to };
    setAnnounce(t('media.moved', { name: label(m!), n: to + 1, total: next.length }));
    run(() => reorderMedia(mosqueId, next.map((x) => x.id)), () => setItems(before));
  }

  function toggle(m: MediaItem, on: boolean) {
    if (busy) return;
    const before = items;
    setItems(items.map((x) => (x.id === m.id ? { ...x, in_rotation: on } : x)));
    run(() => setInRotation(mosqueId, m.id, on), () => setItems(before));
  }

  function remove(id: string) {
    // the card is gone: focus moves to the upload section's heading, as the content lists do to "Tambah"
    run(() => deleteMedia(mosqueId, id), () => {}, () => focusLater('media-upload-title'));
  }

  if (items.length === 0) {
    return (
      <>
        <p className="rounded-[1.25rem] border border-dashed border-line-strong bg-paper px-5 py-6 text-ink-muted">{t('media.empty')}</p>
        <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
      </>
    );
  }

  return (
    <>
      <p className="mb-4 text-ink-muted">{t('media.dragHint')}</p>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      <ul ref={root} aria-label={t('media.listLabel')} className="grid gap-4 sm:grid-cols-2">
        {items.map((m, i) => {
          const titleId = `media-title-${m.id}`;
          return (
            <li
              key={m.id}
              data-media-id={m.id}
              draggable={!pending}
              onDragStart={(e) => {
                setDragId(m.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', m.id);
              }}
              onDragOver={(e) => dragId && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId && dragId !== m.id) moveTo(dragId, i);
                setDragId(null);
              }}
              onDragEnd={() => setDragId(null)}
              className={`flex min-w-0 flex-col overflow-hidden rounded-[1.25rem] border border-line bg-paper ${dragId === m.id ? 'opacity-50' : ''}`}
            >
              <div className="relative aspect-[4/3] bg-indigo-deep">
                {m.kind === 'image' ? (
                  // eslint-disable-next-line @next/next/no-img-element -- signed storage URL, not optimisable by next/image
                  <img src={m.url} alt={label(m)} draggable={false} className="size-full object-cover" />
                ) : (
                  <video src={m.url} preload="metadata" muted playsInline aria-label={label(m)} className="size-full object-cover" />
                )}
                {m.kind === 'video' && <span className="pill-muted absolute top-2 left-2">{t('media.video')}</span>}
              </div>
              <div className="flex flex-1 flex-col gap-1 p-4">
                <p id={titleId} data-media-name className="font-semibold [overflow-wrap:anywhere]">
                  {label(m)}
                </p>
                {m.place_id && <p className="text-sm text-ink-muted">{m.place_id}</p>}
                {m.credit ? (
                  <>
                    <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">{t('media.creditLine', { credit: m.credit })}</p>
                    <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">{t('media.licenceLine', { licence: m.licence })}</p>
                  </>
                ) : (
                  <p className="text-sm text-ink-muted">{t('media.ownLine')}</p>
                )}
                {m.kind === 'video' && (
                  <p className="mt-1">
                    <span className="pill-muted">{t(m.phoneVariant ? 'media.phoneYes' : 'media.phoneNo')}</span>
                  </p>
                )}
                {!m.in_rotation && (
                  <p className="mt-1">
                    <span className="pill-muted">{t('media.notShown')}</span>
                  </p>
                )}

                <label className="mt-2 flex min-h-11 items-center gap-3 font-semibold">
                  <input type="checkbox" className="size-5 accent-[var(--indigo)]" checked={m.in_rotation} aria-disabled={busy || undefined} onChange={(e) => toggle(m, e.target.checked)} />
                  {t('media.show')}
                </label>

                {confirming === m.id ? (
                  <ConfirmPanel
                    id={titleId} className="mt-2"
                    title={t('content.deleteTitle', { name: label(m) })}
                    warn={t('media.deleteWarn')}
                    confirmLabel={pending ? t('content.deleting') : t('content.deleteYes')}
                    cancelLabel={t('content.cancel')}
                    pending={pending}
                    onConfirm={() => remove(m.id)}
                    onCancel={() => {
                      setConfirming(null);
                      focusLater(`del-${m.id}`);
                    }}
                  />
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-move="up"
                      className="btn-secondary !px-3"
                      aria-label={t('media.moveUp', { name: label(m) })}
                      aria-disabled={busy || i === 0}
                      onClick={() => moveTo(m.id, i - 1, 'up')}
                    >
                      <Icon name="arrowUp" className="size-5" />
                    </button>
                    <button
                      type="button"
                      data-move="down"
                      className="btn-secondary !px-3"
                      aria-label={t('media.moveDown', { name: label(m) })}
                      aria-disabled={busy || i === items.length - 1}
                      onClick={() => moveTo(m.id, i + 1, 'down')}
                    >
                      <Icon name="arrowDown" className="size-5" />
                    </button>
                    <button id={`del-${m.id}`} type="button" className="btn-secondary ml-auto" aria-describedby={titleId} aria-disabled={busy || undefined} onClick={() => !busy && setConfirming(m.id)}>
                      {t('content.delete')}
                    </button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
    </>
  );
}
