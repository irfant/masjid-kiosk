import type { Lang } from '@masjid/core';
import { esc } from '@masjid/web';
import { t } from './strings';
import { durationLabel } from './views/util';

export type PlayerState = { src: string | null; title: string; playing: boolean; position: number; duration: number };
type Listener = (s: PlayerState) => void;

const PLAY = '<path d="M8 5v14l11-7z" fill="currentColor"/>';
const PAUSE = '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/>';
const icon = (p: string) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;

/**
 * The page's one <audio> element and the mini-bar that shows whatever is playing. It lives outside
 * the re-rendered page, so a recording keeps playing while the worshipper moves between views.
 * Any view can drive it: `play(src, title, { onEnded })` takes over from the previous caller.
 */
export class AudioPlayer {
  readonly audio: HTMLAudioElement = document.createElement('audio');
  private src: string | null = null;
  private title = '';
  private playing = false;
  private scrubbing = false;
  private lang: Lang = 'id';
  private onEnded: (() => void) | undefined;
  private readonly listeners = new Set<Listener>();
  private bar: HTMLElement | null = null;

  constructor() {
    const a = this.audio;
    a.preload = 'none';
    const set = (playing: boolean) => () => {
      this.playing = playing;
      this.emit();
    };
    a.addEventListener('play', set(true));
    a.addEventListener('pause', set(false));
    a.addEventListener('error', set(false));
    a.addEventListener('ended', () => {
      this.playing = false;
      this.emit();
      this.onEnded?.();
    });
    a.addEventListener('loadedmetadata', () => this.emit());
    a.addEventListener('durationchange', () => this.emit());
    a.addEventListener('timeupdate', () => this.paintTime());
  }

  state(): PlayerState {
    const d = this.audio.duration;
    return { src: this.src, title: this.title, playing: this.playing, position: this.audio.currentTime || 0, duration: Number.isFinite(d) ? d : 0 };
  }

  /** How many views are listening (tests). */
  listenerCount(): number {
    return this.listeners.size;
  }

  /** Calls `cb` whenever playback starts, stops or changes track (not on every tick). */
  onChange(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  play(src: string, title: string, opts: { onEnded?: () => void } = {}): void {
    const same = src === this.src;
    this.onEnded = opts.onEnded;
    this.title = title;
    if (!same) {
      this.src = src;
      this.audio.src = src;
    }
    this.emit();
    // A refused play() (autoplay rules, a dropped connection) leaves the bar paused, not broken.
    try {
      void Promise.resolve(this.audio.play()).catch(() => {});
    } catch {}
  }

  pause(): void {
    this.audio.pause();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else if (this.src) this.play(this.src, this.title, this.onEnded ? { onEnded: this.onEnded } : {});
  }

  seek(seconds: number): void {
    this.audio.currentTime = Math.max(0, seconds);
    this.paintTime();
  }

  /** Re-labels the bar when the page language changes. */
  setLang(lang: Lang): void {
    this.lang = lang;
    this.paintLabels();
  }

  /** Puts the audio element and the bar (hidden until something is loaded) at the end of `parent`. */
  mount(parent: HTMLElement): void {
    const bar = document.createElement('div');
    bar.className = 'minibar';
    bar.hidden = true;
    bar.setAttribute('role', 'region');
    bar.innerHTML =
      '<button type="button" class="mb-btn"></button><div class="mb-main"><div class="mb-title clamp"></div><input type="range" min="0" max="0" step="1" value="0"></div><span class="mb-time num"></span>';
    bar.prepend(this.audio);
    parent.append(bar);
    this.bar = bar;
    bar.querySelector('button')!.addEventListener('click', () => this.toggle());
    const range = bar.querySelector('input')!;
    // `input` fires while dragging (only the label follows); `change` is the release, and the seek.
    range.addEventListener('input', () => {
      this.scrubbing = true;
      this.paintTime(Number(range.value));
    });
    range.addEventListener('change', () => {
      this.scrubbing = false;
      this.seek(Number(range.value));
    });
    this.paintLabels();
    this.onChange(() => this.paint());
  }

  private emit(): void {
    const s = this.state();
    for (const cb of [...this.listeners]) cb(s);
  }

  private paintLabels(): void {
    if (!this.bar) return;
    this.bar.setAttribute('aria-label', t('playerLabel', this.lang));
    this.bar.querySelector('input')!.setAttribute('aria-label', t('position', this.lang));
    this.paint();
  }

  private paint(): void {
    const bar = this.bar;
    if (!bar) return;
    bar.hidden = !this.src;
    document.body.classList.toggle('has-player', !!this.src);
    const btn = bar.querySelector('button')!;
    btn.innerHTML = icon(this.playing ? PAUSE : PLAY);
    btn.setAttribute('aria-label', t(this.playing ? 'pause' : 'play', this.lang));
    bar.querySelector('.mb-title')!.innerHTML = esc(this.title);
    this.paintTime();
  }

  private paintTime(shown?: number): void {
    const bar = this.bar;
    if (!bar || (this.scrubbing && shown === undefined)) return;
    const { position, duration } = this.state();
    const range = bar.querySelector('input')!;
    range.max = String(Math.floor(duration));
    range.disabled = duration <= 0;
    if (!this.scrubbing) range.value = String(Math.floor(position));
    bar.querySelector('.mb-time')!.textContent = `${durationLabel(shown ?? position)}${duration > 0 ? ` / ${durationLabel(duration)}` : ''}`;
  }
}
