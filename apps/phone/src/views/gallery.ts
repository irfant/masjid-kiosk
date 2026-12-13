import type { Lang, Snapshot } from '@masjid/core';
import { esc } from '@masjid/web';
import { lt, t } from '../strings';
import { heading, mediaUrl, view } from './util';

/** The mosque's photos (not the TV videos), each with the credit and licence the licence asks for. */
export function renderGallery(s: Snapshot, _now: Date, lang: Lang): HTMLElement {
  const figs = s.content.photos
    .filter((p) => p.kind === 'image')
    .map(
      (p) =>
        `<figure class="photo"><img src="${esc(mediaUrl(p.file))}" alt="${esc(p.name)}" loading="lazy" decoding="async"><figcaption><b>${esc(p.name)}</b>, ${esc(lt(p.place, lang))}<br>${esc(p.credit)} · ${esc(p.licence)}</figcaption></figure>`,
    );
  return view(heading('galleryTitle', lang) + (figs.join('') || `<section class="card"><p>${t('noPhotos', lang)}</p></section>`));
}
