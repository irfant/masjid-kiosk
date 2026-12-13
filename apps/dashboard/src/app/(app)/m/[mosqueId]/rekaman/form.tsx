'use client';

import { zonedTimeToInstant } from '@masjid/core';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition } from 'react';
import { ConfirmPanel, focusLater } from '@/components/confirm-panel';
import { Field, fieldErrors } from '@/components/form-bits';
import { Icon } from '@/components/icons';
import { SaveToast } from '@/components/save-toast';
import { getT, type Lang } from '@/i18n';
import { lm } from '@/i18n/local';
import { deleteAudioItem, saveAudioItem } from '@/lib/audio/actions';
import type { AudioListItem } from '@/lib/audio/data';
import { AUDIO_KINDS, AUDIO_LIMITS, checkAudioFile, emptyAudioDraft, formatDuration, parseAudioDraft, type AudioDraft } from '@/lib/audio/draft';
import { formatDate } from '@/lib/format';
import { sha256Hex } from '@/lib/image-resize';
import { UploadError, uploadBlob } from '@/lib/media/transfer';
import { fieldIdForPath, type Issue, type SaveResult } from '@/lib/save-result';

type Props = { lang: Lang; mosqueId: string; tz: string; items: AudioListItem[] };
type Mode = { row?: AudioListItem } | null;

const UNKNOWN = (): SaveResult => ({ ok: false, saved: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });
const fail = (issues: Issue[]): SaveResult => ({ ok: false, saved: false, issues });

/** The length of an audio file from its metadata (an `Audio` element); null when the browser cannot tell. */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done(null), 10_000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      clearTimeout(timer);
      done(Number.isFinite(a.duration) && a.duration > 0 ? Math.max(1, Math.round(a.duration)) : null);
    };
    a.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    a.src = url;
  });
}

const draftOf = (r: AudioListItem): AudioDraft => ({ kind: r.kind, title_id: r.title_id, title_en: r.title_en, speaker: r.speaker, date: r.date ?? '' });

/**
 * The Rekaman page body: the recordings, newest first, with add (upload a file, then its details),
 * edit (details only) and delete. Every change goes to a server action that publishes.
 */
export function Recordings({ lang, mosqueId, tz, items }: Props) {
  const t = getT(lang);
  const router = useRouter();
  const uid = useId();
  const [mode, setMode] = useState<Mode>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [draft, setDraft] = useState<AudioDraft>(emptyAudioDraft());
  const [phase, setPhase] = useState<null | { step: 'reading' } | { step: 'uploading'; pct: number } | { step: 'saving' }>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const busy = phase !== null || pending;
  const errors = fieldErrors(result, lang);
  const set = (patch: Partial<AudioDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const title = (r: AudioListItem) => (lang === 'en' && r.title_en.trim() ? r.title_en : r.title_id);

  const done = (r: SaveResult) => {
    setResult(r);
    if (r.ok || r.saved) {
      setMode(null);
      setConfirming(null);
      router.refresh();
      setTimeout(() => addRef.current?.focus(), 0);
    }
  };

  function show(r: SaveResult) {
    setResult(r);
    if (r.ok) return;
    const first = r.issues.map((i) => fieldIdForPath(i.path)).find((id) => id && document.getElementById(id));
    if (first) document.getElementById(first)?.focus();
  }

  function open(next: Mode) {
    setResult(null);
    setDraft(next?.row ? draftOf(next.row) : emptyAudioDraft());
    setMode(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !mode) return;
    const editing = mode.row;
    const local = parseAudioDraft(draft);
    const file = fileRef.current?.files?.[0];
    const issues: Issue[] = local.ok ? [] : [...local.issues];
    let checked: ReturnType<typeof checkAudioFile> | null = null;
    if (!editing) {
      if (!file) issues.push({ path: 'field.file', message: lm('rekaman.noFile') });
      else {
        checked = checkAudioFile(file);
        if (!checked.ok) issues.push({ path: 'field.file', message: checked.message });
      }
    }
    if (issues.length > 0) return show(fail(issues));

    try {
      let mediaId: string | undefined;
      if (!editing && file && checked?.ok) {
        setPhase({ step: 'reading' });
        const [duration, sha256] = await Promise.all([readDuration(file), sha256Hex(file)]);
        const c = await uploadBlob(
          file,
          { mosqueId, sha256, ext: checked.ext, bytes: file.size, kind: 'audio', contentType: checked.contentType },
          { name: draft.title_id.trim(), duration_s: duration },
          lang,
          { uploading: (pct) => setPhase({ step: 'uploading', pct }), saving: () => setPhase({ step: 'saving' }) },
        );
        if (typeof c.id !== 'string') throw new UploadError(t('media.fail.generic'));
        mediaId = c.id;
      }
      setPhase({ step: 'saving' });
      const r = await saveAudioItem(mosqueId, editing ? { id: editing.id, draft } : { mediaId, draft });
      if (r.ok || r.saved) done(r);
      else show(r);
    } catch (err) {
      show(err instanceof UploadError ? fail([{ path: 'field.file', message: { id: err.message, en: err.message } }]) : UNKNOWN());
    } finally {
      setPhase(null);
    }
  }

  function remove(id: string) {
    start(async () => {
      try {
        done(await deleteAudioItem(mosqueId, id));
      } catch {
        setResult(UNKNOWN());
      }
    });
  }

  const status =
    phase === null
      ? null
      : phase.step === 'reading'
        ? t('rekaman.reading')
        : phase.step === 'uploading'
          ? t('media.step.uploading', { pct: phase.pct })
          : t('media.step.saving');

  if (mode) {
    const editing = mode.row;
    return (
      <>
        <form onSubmit={submit} noValidate aria-labelledby={`${uid}-h`} className="max-w-3xl rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6">
          <h2 id={`${uid}-h`} className="text-xl font-bold">
            {t(editing ? 'rekaman.editing' : 'rekaman.new')}
          </h2>
          <fieldset disabled={busy} className="mt-5 grid gap-5">
            {!editing && (
              <Field id="f-file" label={t('rekaman.file')} hint={t('rekaman.fileHint')} error={errors['f-file']}>
                {(p) => <input {...p} ref={fileRef} type="file" accept=".mp3,.m4a,audio/mpeg,audio/mp4" className="field py-2.5" />}
              </Field>
            )}
            <div className="max-w-sm">
              <Field id="f-kind" label={t('rekaman.kind')} error={errors['f-kind']}>
                {(p) => (
                  <select {...p} className="field" value={draft.kind} onChange={(e) => set({ kind: e.target.value })}>
                    {AUDIO_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`rekaman.kind.${k}`)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            <Field id="f-title_id" label={t('rekaman.title')} error={errors['f-title_id']}>
              {(p) => <input {...p} className="field" type="text" autoComplete="off" maxLength={AUDIO_LIMITS.title} value={draft.title_id} onChange={(e) => set({ title_id: e.target.value })} />}
            </Field>
            <Field id="f-title_en" label={t('rekaman.titleEn')} error={errors['f-title_en']}>
              {(p) => <input {...p} className="field" type="text" autoComplete="off" maxLength={AUDIO_LIMITS.title} value={draft.title_en} onChange={(e) => set({ title_en: e.target.value })} />}
            </Field>
            <Field id="f-speaker" label={t('rekaman.speaker')} error={errors['f-speaker']}>
              {(p) => <input {...p} className="field" type="text" autoComplete="off" maxLength={AUDIO_LIMITS.speaker} value={draft.speaker} onChange={(e) => set({ speaker: e.target.value })} />}
            </Field>
            <div className="max-w-sm">
              <Field id="f-date" label={t('rekaman.date')} error={errors['f-date']}>
                {(p) => <input {...p} className="field num" type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} />}
              </Field>
            </div>
          </fieldset>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? t('save.saving') : t('save.submit')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setMode(null)} disabled={busy}>
              {t('content.cancel')}
            </button>
          </div>
          <p role="status" aria-live="polite" className="mt-3 text-sm text-ink-muted">
            {status ?? t('save.hint')}
          </p>
          {phase?.step === 'uploading' && <progress className="mt-1.5 h-2 w-full max-w-sm accent-[var(--indigo)]" max={100} value={phase.pct} aria-label={t('media.progressLabel')} />}
        </form>
        <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
      </>
    );
  }

  return (
    <>
      <div className="mb-5">
        <button ref={addRef} type="button" className="btn-primary" onClick={() => open({})}>
          <Icon name="plus" className="size-5" />
          {t('rekaman.add')}
        </button>
      </div>

      {items.length === 0 ? (
        <p className="max-w-3xl rounded-[1.25rem] border border-dashed border-line-strong bg-paper px-5 py-6 text-ink-muted">{t('rekaman.empty')}</p>
      ) : (
        <ul aria-label={t('rekaman.listLabel')} className="grid max-w-3xl gap-3">
          {items.map((r) => {
            const titleId = `row-title-${r.id}`;
            return (
              <li key={r.id} data-row-id={r.id} className="rounded-[1.25rem] border border-line bg-paper p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <p id={titleId} className="font-semibold [overflow-wrap:anywhere]">
                      {title(r)}
                    </p>
                    <p className="mt-1">
                      <span className="pill-muted">{t(`rekaman.kind.${r.kind}`)}</span>
                    </p>
                    {r.speaker && <p className="mt-1.5 text-sm text-ink-muted [overflow-wrap:anywhere]">{t('rekaman.speakerLine', { name: r.speaker })}</p>}
                    {r.date && <p className="mt-0.5 text-sm text-ink-muted">{formatDate(zonedTimeToInstant(r.date, '12:00', tz), tz, lang)}</p>}
                    {r.duration_s !== null && <p className="mt-0.5 text-sm text-ink-muted">{t('rekaman.duration', { time: formatDuration(r.duration_s) })}</p>}
                  </div>
                  {confirming !== r.id && (
                    <div className="flex flex-none gap-2">
                      <button type="button" className="btn-secondary" aria-describedby={titleId} onClick={() => open({ row: r })}>
                        {t('content.edit')}
                      </button>
                      <button id={`del-${r.id}`} type="button" className="btn-secondary" aria-describedby={titleId} onClick={() => setConfirming(r.id)}>
                        {t('content.delete')}
                      </button>
                    </div>
                  )}
                </div>
                {confirming === r.id && (
                  <ConfirmPanel
                    id={titleId}
                    title={t('content.deleteTitle', { name: title(r).length > 60 ? `${title(r).slice(0, 57)}…` : title(r) })}
                    warn={t('rekaman.deleteWarn')}
                    confirmLabel={pending ? t('content.deleting') : t('content.deleteYes')}
                    cancelLabel={t('content.cancel')}
                    pending={pending}
                    onConfirm={() => remove(r.id)}
                    onCancel={() => {
                      setConfirming(null);
                      focusLater(`del-${r.id}`);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
    </>
  );
}
