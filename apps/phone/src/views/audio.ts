import type { Lang, Snapshot } from '@masjid/core';
import { esc } from '@masjid/web';
import type { AudioPlayer } from '../player';
import { lt, t, type StringKey } from '../strings';
import { durationLabel, heading, mediaUrl, view, ymdLabel, type DisposableView } from './util';

type Rec = Snapshot['content']['audio'][number];
const KINDS: [Rec['kind'], StringKey][] = [
  ['sermon', 'kindSermon'],
  ['class', 'kindClass'],
  ['other', 'kindOther'],
];

/** Newest first; a recording with no date goes after the dated ones. */
const newestFirst = (a: Rec, b: Rec): number => (b.date ?? '').localeCompare(a.date ?? '');

/** Recordings grouped by kind. A tap plays through the shared player, which keeps going across views. */
export function renderAudio(s: Snapshot, _now: Date, lang: Lang, player: AudioPlayer): HTMLElement {
  const groups = KINDS.flatMap(([kind, label]) => {
    const recs = s.content.audio.filter((r) => r.kind === kind).sort(newestFirst);
    if (!recs.length) return [];
    const rows = recs.map((r) => {
      const meta = [r.speaker, r.date ? ymdLabel(r.date, lang) : '', r.durationS ? durationLabel(r.durationS) : ''].filter(Boolean).map(esc).join(' · ');
      return `<li><button type="button" class="rec" data-file="${esc(r.file)}" aria-pressed="false"><span class="rec-t">${esc(lt(r.title, lang))}</span><span class="rec-m num">${meta}</span></button></li>`;
    });
    return [`<section class="card"><h3>${t(label, lang)}</h3><ul>${rows.join('')}</ul></section>`];
  });
  const el = view(heading('recordingsTitle', lang) + (groups.join('') || `<section class="card"><p>${t('noRecordings', lang)}</p></section>`));

  const byFile = new Map(s.content.audio.map((r) => [mediaUrl(r.file), r]));
  const buttons = [...el.querySelectorAll<HTMLButtonElement>('button[data-file]')];
  const mark = (src: string | null, playing: boolean) => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(playing && src === mediaUrl(b.dataset.file!)));
  };
  for (const b of buttons) {
    b.addEventListener('click', () => {
      const src = mediaUrl(b.dataset.file!);
      const rec = byFile.get(src)!;
      // Tapping the item that is playing pauses it.
      if (player.state().src === src && player.state().playing) player.pause();
      else player.play(src, lt(rec.title, lang));
    });
  }
  mark(player.state().src, player.state().playing);
  // The page is rebuilt on every refresh. The owner calls dispose() when it replaces this view; as a
  // backstop, a view that is no longer on the page (checked once it has had a chance to be inserted)
  // retires its listener on the next change.
  let born = false;
  queueMicrotask(() => (born = true));
  const off = player.onChange((st) => {
    if (born && !el.isConnected) return off();
    mark(st.src, st.playing);
  });
  (el as DisposableView).dispose = off;
  return el;
}
