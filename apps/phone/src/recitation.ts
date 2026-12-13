import { apiUrl } from '@masjid/web';
import type { AudioPlayer } from './player';

export type Position = { n: number; a: number };
type Listener = (cur: Position | null) => void;

const pad3 = (n: number) => String(n).padStart(3, '0');

/**
 * Per-ayah recitation through the page's shared <audio>: the hub holds one MP3 per ayah, and this plays
 * them one after another from wherever the worshipper tapped, to the end of the surah. It keeps the
 * place (`current()`) so whichever reader view is on the page can highlight it, and lets go as soon as
 * something else (a recording) takes the player.
 */
export class Recitation {
  /** The place; a = 0 is the bismillah (001001) that opens every surah except 1 and 9. */
  private cur: Position | null = null;
  private curSrc: string | null = null;
  /** Where a finished surah stopped, so the mini-bar's play button can pick the last ayah up again. */
  private last: { pos: Position; src: string } | null = null;
  private pre: HTMLAudioElement | null = null;
  private preSrc: string | null = null;
  private readonly listeners = new Set<Listener>();

  constructor(
    private readonly player: AudioPlayer,
    private readonly reciter: string,
    private readonly info: {
      /** How many ayahs surah `n` has. */
      ayahsIn: (n: number) => number;
      /** What the mini-bar calls ayah `a` of surah `n` (a = 0: its bismillah). */
      label: (n: number, a: number) => string;
    },
  ) {
    player.onChange((s) => {
      if (this.cur) {
        if (s.src !== this.curSrc) {
          this.cur = this.curSrc = null;
          this.preload(null);
        }
        this.emit(); // taken over, or play / pause: the highlight and buttons follow
      } else if (this.last) {
        if (s.src !== this.last.src) this.last = null;
        else if (s.playing) {
          // Replayed from the mini-bar after the surah ended: it is the recitation's ayah again.
          this.cur = this.last.pos;
          this.curSrc = this.last.src;
          this.last = null;
          this.emit();
        }
      }
    });
  }

  private url(n: number, a: number): string {
    return apiUrl(`/quran-audio/${encodeURIComponent(this.reciter)}/${pad3(n)}${pad3(a)}.mp3`);
  }

  current(): Position | null {
    return this.cur;
  }

  /** True while the ayah being recited is actually sounding (not paused). */
  playing(): boolean {
    return !!this.cur && this.player.state().playing;
  }

  /** The file being fetched ahead of time, or null (tests). */
  preloaded(): string | null {
    return this.preSrc;
  }

  /** The element doing the fetching ahead (tests). */
  preloadElement(): HTMLAudioElement | null {
    return this.pre;
  }

  /** Calls `cb` whenever the place changes or playback pauses / resumes. Returns the unsubscribe. */
  onChange(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /**
   * Plays ayah `a` of surah `n`, then each ayah after it; stops after the last one. Starting at ayah 1 of any surah
   * except 1 and 9 begins with the bismillah (001001.mp3), which the source prints in front of that ayah.
   */
  playFrom(n: number, a: number): void {
    const count = this.info.ayahsIn(n);
    if (!Number.isInteger(a) || a < 1 || a > count) return;
    this.start(n, a === 1 && n !== 1 && n !== 9 ? 0 : a, count);
  }

  private start(n: number, a: number, count: number): void {
    const src = a === 0 ? this.url(1, 1) : this.url(n, a);
    this.cur = { n, a };
    this.curSrc = src;
    this.last = null;
    this.preload(a < count ? this.url(n, a + 1) : null);
    this.player.play(src, this.info.label(n, a), {
      onEnded: () => {
        // Only the item still on the player advances; a recording that replaced it never reaches here.
        if (this.curSrc !== src) return;
        if (a < count) this.start(n, a + 1, count);
        else {
          this.last = { pos: { n, a }, src };
          this.cur = this.curSrc = null;
          this.preload(null);
          this.emit();
        }
      },
    });
    this.emit();
  }

  /** A tap on an ayah's button: the ayah that is on the player pauses or resumes; any other one starts. */
  toggle(n: number, a: number): void {
    const c = this.cur;
    // During ayah 1's own bismillah, ayah 1's button is the one that is playing.
    if (c && c.n === n && (c.a === a || (a === 1 && c.a === 0))) this.player.toggle();
    else this.playFrom(n, a);
  }

  /** Asks for the next file now, so the hop to the next ayah has no gap on a slow link; null cancels a request in flight. */
  private preload(src: string | null): void {
    this.preSrc = src;
    if (!src) {
      if (this.pre?.hasAttribute('src')) {
        this.pre.removeAttribute('src');
        try {
          this.pre.load(); // a removed src alone leaves the download running
        } catch {}
      }
      return;
    }
    this.pre ??= Object.assign(document.createElement('audio'), { preload: 'auto' as const });
    this.pre.src = src;
  }

  private emit(): void {
    for (const cb of [...this.listeners]) cb(this.cur);
  }
}
