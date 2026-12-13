import { dtf, localDateOf, type Lang, type Snapshot } from '@masjid/core';
import { esc } from '@masjid/web';
import { lt, t } from '../strings';
import { hasTimes, type ClockState } from '../clock';
import { heading, LOCALE, view } from './util';

/** Weekday names by day number (0 = Sunday), from any known Sunday. */
const weekday = (day: number, lang: Lang): string =>
  dtf(LOCALE[lang], { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + day, 12)));

/**
 * The weekly class schedule, one card per weekday that has a class, starting with today. A clock the
 * hub does not vouch for says nothing about which day it is: the week then runs Monday to Sunday with no "today".
 */
export function renderClasses(s: Snapshot, now: Date, lang: Lang, clock: ClockState): HTMLElement {
  const dated = hasTimes(clock);
  const today = dated ? new Date(`${localDateOf(now, s.mosque.timezone)}T12:00:00Z`).getUTCDay() : 1;
  const cards: string[] = [];
  for (let i = 0; i < 7; i++) {
    const day = (today + i) % 7;
    const classes = s.content.classes.filter((c) => c.day === day);
    if (!classes.length) continue;
    const rows = classes.map(
      (c) => `<li><span class="slot">${esc(lt(c.slot, lang))}</span><b>${esc(lt(c.title, lang))}</b><br>${esc(c.teacher)}</li>`,
    );
    const name = esc(weekday(day, lang)) + (dated && i === 0 ? ` · ${t('today', lang)}` : '');
    cards.push(`<section class="card"><h3>${name}</h3><ul>${rows.join('')}</ul></section>`);
  }
  return view(heading('classesTitle', lang) + (cards.join('') || `<section class="card"><p>${t('noClasses', lang)}</p></section>`));
}
