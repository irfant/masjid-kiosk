import type { Snapshot } from './snapshot';
import type { LocalText } from './types';

type Windowed = { from?: string | undefined; until?: string | undefined };

/** True when `now` is inside the half-open window [from, until); a missing end is open. */
export function inWindow(w: Windowed, now: Date): boolean {
  const t = now.getTime();
  return (!w.from || Date.parse(w.from) <= t) && (!w.until || t < Date.parse(w.until));
}

type Announcement = Snapshot['content']['announcements'][number];

/** Whether an announcement is meant for the screen with this key (the phone is a screen too). */
export const announcedTo = (a: Announcement, screenKey: string): boolean =>
  a.screens === 'all' || a.screens.includes(screenKey);

/** Announcements for one screen that are inside their window at `now`. */
export function visibleAnnouncements(s: Snapshot, now: Date, screenKey: string): Announcement[] {
  return s.content.announcements.filter((a) => announcedTo(a, screenKey) && inWindow(a, now));
}

/** News texts inside their window at `now`. */
export function visibleNews(s: Snapshot, now: Date): LocalText[] {
  return s.content.news.filter((n) => inWindow(n, now)).map((n) => n.text);
}
