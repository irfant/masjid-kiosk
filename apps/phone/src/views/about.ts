import type { Lang, Snapshot } from '@masjid/core';
import type { QuranIndex, SourceCredit } from '@masjid/quran';
import { esc } from '@masjid/web';
import { reciterName } from '../reciters';
import { t } from '../strings';
import { heading, view } from './util';

export type AboutData = {
  /** `quran/index.json`: null when the data is not installed, undefined while it is still loading. */
  quran: QuranIndex | null | undefined;
  /** The reciter the hub holds recitations of, if any. */
  reciter: string | null | undefined;
};

const FONTS = ['Plus Jakarta Sans', 'Bricolage Grotesque', 'Noto Naskh Arabic', 'Amiri Quran'];

/** The source repository, injected at build time as <meta name="masjid-source-url">; http(s) only. */
function sourceUrl(): string | null {
  const v = document.querySelector('meta[name="masjid-source-url"]')?.getAttribute('content')?.trim() ?? '';
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : null;
}

const credit = (c: SourceCredit, lang: Lang): string =>
  `<p><b>${esc(c.title)}</b><br><span class="num">${esc(c.url)}</span></p><p class="notice">${t('source', lang)}: ${esc(c.licence)}</p>`;

function quranSection(q: AboutData["quran"], reciter: string | null | undefined, lang: Lang): string {
  if (q === undefined) return `<section class="card"><h3>${t('quranCredits', lang)}</h3><p>${t('quranLoading', lang)}</p></section>`;
  if (q === null) return `<section class="card"><h3>${t('quranCredits', lang)}</h3><p>${t('quranMissing', lang)}</p></section>`;
  // The licence notice is Tanzil's own text and must be shown as it is, line breaks and all.
  const text = `<p><b>${t('arabicText', lang)}</b>: ${esc(q.text.title)}<br><span class="num">${esc(q.text.url)}</span></p><pre class="tanzil">${esc(q.text.licence)}</pre>`;
  // A translation's header lines are credits (who made it, where it came from), not a licence.
  const tr = q.translations.map((x) => `<p><b>${t('translation', lang)}</b>: ${esc(x.name)}</p>${credit(x.credit, lang)}`).join('');
  const rec = reciter ? `<p><b>${t('reciter', lang)}</b>: ${esc(reciterName(reciter))}</p>` : '';
  return `<section class="card"><h3>${t('quranCredits', lang)}</h3>${text}${tr}${rec}</section>`;
}

export function renderAbout(s: Snapshot, _now: Date, lang: Lang, data: AboutData): HTMLElement {
  const photos = s.content.photos.map((p) => `<li><b>${esc(p.name)}</b>: ${esc(p.credit)} · ${esc(p.licence)}</li>`);
  const url = sourceUrl();
  const src = url ? `<p><a href="${esc(url)}" rel="noopener" class="num">${esc(url)}</a></p>` : '';
  return view(
    heading('aboutTitle', lang) +
      (photos.length ? `<section class="card"><h3>${t('photoCredits', lang)}</h3><ul>${photos.join('')}</ul></section>` : '') +
      quranSection(data.quran, data.reciter, lang) +
      `<section class="card"><h3>${t('fontLicences', lang)}</h3><p>${FONTS.map(esc).join(', ')}: SIL Open Font License 1.1</p></section>` +
      `<section class="card"><h3>${t('softwareLicence', lang)}</h3><p>${t('softwareBody', lang)}</p>${src}</section>` +
      `<section class="card"><h3>${t('privacy', lang)}</h3><p>${t('privacyLine', lang)}</p></section>`,
  );
}
