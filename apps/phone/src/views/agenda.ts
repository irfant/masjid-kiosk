import { dtf, type Lang, type Snapshot } from '@masjid/core';
import { esc } from '@masjid/web';
import { lt, t } from '../strings';
import { hasTimes, type ClockState } from '../clock';
import { heading, LOCALE, view } from './util';

/** Every event still to come, soonest first; the weekday is a claim about the calendar, so only a vouched clock gets it. */
export function renderAgenda(s: Snapshot, now: Date, lang: Lang, clock: ClockState): HTMLElement {
  const events = s.content.events.filter((e) => Date.parse(e.start) >= now.getTime()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const fmt = dtf(LOCALE[lang], { ...(hasTimes(clock) ? { weekday: 'short' as const } : {}), day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: s.mosque.timezone });
  const rows = events.map((e) => `<li><span class="num">${esc(fmt.format(new Date(e.start)))}</span><br><b>${esc(lt(e.title, lang))}</b>, ${esc(lt(e.place, lang))}</li>`);
  const body = rows.length ? `<section class="card agenda"><ul>${rows.join('')}</ul></section>` : `<section class="card"><p>${t('noEvents', lang)}</p></section>`;
  return view(heading('agendaTitle', lang) + body);
}
