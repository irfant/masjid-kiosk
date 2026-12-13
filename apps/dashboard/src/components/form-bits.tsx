import type { ReactNode } from 'react';
import type { Lang } from '@/i18n';
import { fieldIdForPath, type SaveResult } from '@/lib/save-result';

export function PageHeader({ eyebrow, title, intro, place }: { eyebrow: string; title: string; intro: string; place?: string }) {
  return (
    <header className="mb-6 max-w-3xl lg:mb-8">
      <p className="eyebrow text-soga">{eyebrow}</p>
      <h1 className="mt-2 text-[2.25rem] leading-[1.05] font-extrabold text-balance sm:text-5xl">{title}</h1>
      {place && <p className="mt-2 text-ink-muted">{place}</p>}
      <p className="mt-3 text-lg text-ink-muted">{intro}</p>
    </header>
  );
}

/** A titled card of the settings forms. */
export function SectionCard({ id, title, help, children }: { id: string; title: string; help?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6">
      <h2 id={id} className="text-xl font-bold">
        {title}
      </h2>
      {help && <p className="mt-1 max-w-2xl text-ink-muted">{help}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** A labelled input with optional hint and error text, wired with aria-describedby. */
export function Field({
  id, label, hint, error, children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  /** Receives the props the control must carry. */
  children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode;
}) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <div className="mt-1.5">{children({ id, 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true as const } : {}) })}</div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** field id → message, for the issues of a failed save that map to a field. */
export function fieldErrors(result: SaveResult | null, lang: Lang): Record<string, string> {
  const out: Record<string, string> = {};
  if (!result || result.ok) return out;
  for (const i of result.issues) {
    const f = fieldIdForPath(i.path);
    if (f && !(f in out)) out[f] = i.message[lang];
  }
  return out;
}
