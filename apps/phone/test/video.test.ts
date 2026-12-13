// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { renderVideo } from '../src/views/video';
import { sample } from './fixture';

const vid = (phone?: string) => ({ kind: 'video', file: 'v.mp4', ...(phone ? { phone } : {}), name: 'v', place: { id: 'x', en: 'x' }, credit: 'c', licence: 'l' });
beforeEach(() => { document.head.innerHTML = '<meta name="masjid-api-base" content="">'; });

describe('video view', () => {
  it('says the videos are TV-only when none has a phone version', () => {
    const el = renderVideo(sample((j) => (j.content.photos = [vid(), vid()])), new Date(), 'id');
    expect(el.textContent).toContain('Video hanya tampil di TV masjid');
    expect(el.querySelector('video')).toBeNull();
  });

  it('plays the phone variant lazily and counts the TV-only ones', () => {
    const el = renderVideo(sample((j) => (j.content.photos = [vid('v-phone.mp4'), vid()])), new Date(), 'id');
    const v = el.querySelector('video')!;
    expect(v.getAttribute('preload')).toBe('none');
    expect(v.hasAttribute('poster')).toBe(false);
    expect(el.textContent).toContain('1 video hanya tampil di layar TV masjid');
  });
});
