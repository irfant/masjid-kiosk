import type { Lang, Snapshot } from '@masjid/core';
import { esc } from '@masjid/web';
import { lt, t } from '../strings';
import { heading, mediaUrl, view } from './util';

/**
 * Videos with a small phone variant. Nothing is fetched until play is tapped (`preload="none"`), and
 * the poster frame is left to the browser. TV-only videos are counted, not offered.
 */
export function renderVideo(s: Snapshot, _now: Date, lang: Lang): HTMLElement {
  const videos = s.content.photos.filter((p) => p.kind === 'video');
  const playable = videos.filter((p) => p.phone);
  const tvOnly = videos.length - playable.length;
  const items = playable.map(
    (p) =>
      `<figure class="photo"><video controls preload="none" playsinline src="${esc(mediaUrl(p.phone!))}"></video><figcaption><b>${esc(p.name)}</b>, ${esc(lt(p.place, lang))}<br>${esc(p.credit)} · ${esc(p.licence)}</figcaption></figure>`,
  );
  const none = tvOnly ? t('tvOnlyAll', lang) : t('noVideos', lang);
  const note = tvOnly && playable.length ? `<section class="card"><p>${tvOnly} ${t('tvOnlyVideos', lang)}</p></section>` : '';
  return view(heading('videoTitle', lang) + (items.join('') || `<section class="card"><p>${none}</p></section>`) + note);
}
