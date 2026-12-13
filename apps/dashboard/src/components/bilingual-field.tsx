'use client';

import { getT, type Lang } from '@/i18n';
import { Field } from './form-bits';

type Props = {
  lang: Lang;
  /** Column stem: `title` is held in the draft as `title_id` and `title_en`. */
  col: string;
  label: string;
  max: number;
  multiline?: boolean;
  /** Extra hint under the Indonesian field. */
  hint?: string;
  draft: Record<string, unknown>;
  errors: Record<string, string>;
  onChange: (key: string, value: string) => void;
};

/**
 * Two inputs for one text: Indonesian (the screens always have it) and English (optional, and
 * the screens fall back to Indonesian when it is empty). Ids are `f-<col>_id` and `f-<col>_en`.
 */
export function BilingualField({ lang, col, label, max, multiline, hint, draft, errors, onChange }: Props) {
  const t = getT(lang);
  const text = (k: string) => (typeof draft[k] === 'string' ? (draft[k] as string) : '');
  const limit = t('content.maxChars', { max });
  const one = (suffix: 'id' | 'en') => {
    const key = `${col}_${suffix}`;
    const id = `f-${key}`;
    const name = `${label} (${t(suffix === 'id' ? 'content.langId' : 'content.langEn')})`;
    const hintText = suffix === 'id' ? [hint, limit].filter(Boolean).join(' ') : `${t('content.enHint')} ${limit}`;
    return (
      <Field key={key} id={id} label={name} hint={hintText} error={errors[id]}>
        {(p) =>
          multiline ? (
            <textarea {...p} className="field py-2.5" rows={3} maxLength={max} value={text(key)} onChange={(e) => onChange(key, e.target.value)} />
          ) : (
            <input {...p} className="field" type="text" maxLength={max} value={text(key)} onChange={(e) => onChange(key, e.target.value)} />
          )
        }
      </Field>
    );
  };
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {one('id')}
      {one('en')}
    </div>
  );
}
