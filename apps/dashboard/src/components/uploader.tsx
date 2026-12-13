'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { getT, type Lang } from '@/i18n';
import { checkMediaFile, resizeImage, sha256Hex } from '@/lib/image-resize';
import { UploadError, uploadBlob, type Declared } from '@/lib/media/transfer';
import type { SaveResult } from '@/lib/save-result';
import { Field } from './form-bits';
import { Icon } from './icons';
import { SaveToast } from './save-toast';

type Step = { phase: 'resizing' | 'variant' | 'uploading' | 'saving'; pct?: number } | { phase: 'done'; note?: string } | { phase: 'failed'; why: string };
type Job = { key: number; name: string; step: Step };

const LICENCE_KEYS = ['media.licenceOpt.cc0', 'media.licenceOpt.by', 'media.licenceOpt.bysa', 'media.licenceOpt.permission'] as const;

/**
 * The upload form. Per file: the browser shrinks a photo (or checks a video), hashes the final
 * bytes, asks the server for a signed upload URL (skipped when the mosque already has the file),
 * uploads with progress, and asks the server to add it to the library, which publishes. A video
 * then also gets a phone-sized copy, made here in the browser and uploaded as a variant of it.
 */
export function Uploader({ lang, mosqueId }: { lang: Lang; mosqueId: string }) {
  const t = getT(lang);
  const router = useRouter();
  const uid = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [own, setOwn] = useState(false);
  const [show, setShow] = useState(true);
  const [meta, setMeta] = useState({ name: '', place_id: '', place_en: '', credit: '', licence: '' });
  const [errors, setErrors] = useState<{ file?: string; credit?: string }>({});
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);
  const seq = useRef(0);
  const set = (patch: Partial<typeof meta>) => setMeta((m) => ({ ...m, ...patch }));

  const setStep = (key: number, step: Step) => setJobs((js) => js.map((j) => (j.key === key ? { ...j, step } : j)));

  async function uploadOne(file: File, key: number): Promise<SaveResult | null> {
    const checked = checkMediaFile(file);
    if (!checked.ok) throw new UploadError(checked.message[lang]);
    let blob: Blob = file;
    let width: number | null = null;
    let height: number | null = null;
    if (checked.kind === 'image') {
      setStep(key, { phase: 'resizing' });
      try {
        ({ blob, width, height } = await resizeImage(file));
      } catch {
        throw new UploadError(t('media.fail.decode'));
      }
    }
    const ext = checked.kind === 'image' ? 'jpg' : 'mp4';
    const contentType = checked.kind === 'image' ? 'image/jpeg' : 'video/mp4';
    const sha256 = await sha256Hex(blob);
    const decl: Declared = { mosqueId, sha256, ext, bytes: blob.size, kind: checked.kind, contentType };

    const baseName = file.name.replace(/\.[^.]+$/, '');
    const name = meta.name.trim() || baseName;
    const c = await uploadBlob(
      blob,
      decl,
      {
        width,
        height,
        name,
        place_id: meta.place_id,
        place_en: meta.place_en,
        credit: own ? '' : meta.credit,
        licence: own ? '' : meta.licence,
        ownPhoto: own,
        in_rotation: show,
      },
      lang,
      { uploading: (pct) => setStep(key, { phase: 'uploading', pct }), saving: () => setStep(key, { phase: 'saving' }) },
    );
    const note = checked.kind === 'video' && typeof c.id === 'string' ? await addPhoneVariant(file, c.id, name, key) : undefined;
    setStep(key, { phase: 'done', note });
    return c as SaveResult;
  }

  /**
   * The phone-sized copy of a video that was just saved, uploaded as its variant. The original is
   * already safe, so nothing here fails the upload: the person gets a note instead.
   */
  async function addPhoneVariant(file: File, originalId: string, name: string, key: number): Promise<string | undefined> {
    setStep(key, { phase: 'variant', pct: 0 });
    let copy: File | null;
    let silent = false;
    try {
      const { makePhoneVariantWithInfo, VariantTooLongError } = await import('@/lib/media/video-variant');
      try {
        const made = await makePhoneVariantWithInfo(file, (f) => setStep(key, { phase: 'variant', pct: Math.round(f * 100) }));
        copy = made?.file ?? null;
        silent = made?.silent ?? false;
      } catch (e) {
        return e instanceof VariantTooLongError ? t('media.variant.tooLong') : t('media.variant.failed');
      }
    } catch {
      return t('media.variant.failed');
    }
    if (!copy) return t('media.variant.unsupported');
    try {
      const sha256 = await sha256Hex(copy);
      const decl: Declared = { mosqueId, sha256, ext: 'mp4', bytes: copy.size, kind: 'video', contentType: 'video/mp4', variantOf: originalId };
      await uploadBlob(copy, decl, { name }, lang, {
        uploading: (pct) => setStep(key, { phase: 'uploading', pct }),
        saving: () => setStep(key, { phase: 'saving' }),
      });
      return silent ? t('media.variant.silent') : undefined;
    } catch {
      return t('media.variant.failed');
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const files = [...(fileRef.current?.files ?? [])];
    const next: typeof errors = {};
    if (files.length === 0) next.file = t('media.noFile');
    if (!own && (!meta.credit.trim() || !meta.licence.trim())) next.credit = t('media.creditRequired');
    setErrors(next);
    if (next.file || next.credit) {
      document.getElementById(next.file ? `${uid}-file` : meta.credit.trim() ? `${uid}-licence` : `${uid}-credit`)?.focus();
      return;
    }

    setBusy(true);
    setResult(null);
    const started = files.map((f) => ({ key: ++seq.current, name: f.name, step: { phase: 'resizing' } as Step }));
    setJobs(started);
    let last: SaveResult | null = null;
    let anyDone = false;
    for (const [i, f] of files.entries()) {
      try {
        last = (await uploadOne(f, started[i]!.key)) ?? last;
        anyDone = true;
      } catch (err) {
        setStep(started[i]!.key, { phase: 'failed', why: err instanceof UploadError ? err.message : t('media.fail.generic') });
      }
    }
    setBusy(false);
    if (last) setResult(last);
    if (anyDone) {
      router.refresh();
      setMeta({ name: '', place_id: '', place_en: '', credit: meta.credit, licence: meta.licence });
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <section aria-labelledby="media-upload-title" className="rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6">
      <h2 id="media-upload-title" className="text-xl font-bold">
        {t('media.uploadTitle')}
      </h2>
      <p className="mt-1 text-ink-muted">{t('media.uploadHelp')}</p>
      <form onSubmit={submit} noValidate className="mt-4 grid gap-4">
        <Field id={`${uid}-file`} label={t('media.file')} error={errors.file}>
          {(p) => <input {...p} ref={fileRef} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4" className="field py-2.5" disabled={busy} />}
        </Field>
        <Field id={`${uid}-name`} label={t('media.name')} hint={t('media.nameHint')}>
          {(p) => <input {...p} className="field" maxLength={120} value={meta.name} onChange={(e) => set({ name: e.target.value })} disabled={busy} />}
        </Field>
        <div className="grid gap-4">
          <Field id={`${uid}-place`} label={t('media.place')}>
            {(p) => <input {...p} className="field" maxLength={120} value={meta.place_id} onChange={(e) => set({ place_id: e.target.value })} disabled={busy} />}
          </Field>
          <Field id={`${uid}-place-en`} label={t('media.placeEn')}>
            {(p) => <input {...p} className="field" maxLength={120} value={meta.place_en} onChange={(e) => set({ place_en: e.target.value })} disabled={busy} />}
          </Field>
        </div>

        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input type="checkbox" className="size-5 accent-[var(--indigo)]" checked={own} onChange={(e) => setOwn(e.target.checked)} disabled={busy} />
          {t('media.own')}
        </label>
        {!own && (
          <div className="grid gap-4">
            <Field id={`${uid}-credit`} label={t('media.credit')} error={errors.credit}>
              {(p) => <input {...p} className="field" maxLength={200} value={meta.credit} onChange={(e) => set({ credit: e.target.value })} disabled={busy} />}
            </Field>
            <Field id={`${uid}-licence`} label={t('media.licence')} hint={t('media.licenceHint')}>
              {(p) => (
                <>
                  <input {...p} className="field" maxLength={120} list={`${uid}-licences`} value={meta.licence} onChange={(e) => set({ licence: e.target.value })} disabled={busy} />
                  <datalist id={`${uid}-licences`}>
                    {LICENCE_KEYS.map((k) => (
                      <option key={k} value={t(k)} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
          </div>
        )}

        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input type="checkbox" className="size-5 accent-[var(--indigo)]" checked={show} onChange={(e) => setShow(e.target.checked)} disabled={busy} />
          {t('media.show')}
        </label>

        <div>
          <button type="submit" className="btn-primary" disabled={busy}>
            <Icon name="plus" className="size-5" />
            {busy ? t('media.uploadingNow') : t('media.upload')}
          </button>
        </div>
      </form>

      {jobs.length > 0 && (
        <ul aria-label={t('media.progressLabel')} aria-live="polite" className="mt-5 grid gap-2">
          {jobs.map((j) => (
            <li key={j.key} className="rounded-xl border border-line bg-chalk px-3.5 py-2.5 text-sm" role={j.step.phase === 'failed' ? 'alert' : undefined}>
              <span className="font-semibold [overflow-wrap:anywhere]">{j.name}</span>
              <span className={`block ${j.step.phase === 'failed' ? 'font-semibold text-danger' : 'text-ink-muted'}`}>
                {j.step.phase === 'failed'
                  ? t('media.step.failed', { why: j.step.why })
                  : j.step.phase === 'uploading' || j.step.phase === 'variant'
                    ? t(`media.step.${j.step.phase}`, { pct: j.step.pct ?? 0 })
                    : t(`media.step.${j.step.phase}`)}
              </span>
              {j.step.phase === 'done' && j.step.note && <span className="block text-ink-muted">{j.step.note}</span>}
              {(j.step.phase === 'uploading' || j.step.phase === 'variant') && (
                <progress className="mt-1.5 h-2 w-full accent-[var(--indigo)]" max={100} value={j.step.pct ?? 0} aria-label={t('media.progressLabel')} />
              )}
            </li>
          ))}
        </ul>
      )}
      <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
    </section>
  );
}
