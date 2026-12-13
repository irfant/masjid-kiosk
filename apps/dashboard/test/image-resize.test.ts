import { describe, expect, it } from 'vitest';
import { checkMediaFile, fitWithin, resizeImage, sha256Hex, type ImageIo } from '@/lib/image-resize';

describe('image resize', () => {
  it('resize keeps aspect and caps 1920', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1920, height: 1440 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1440, height: 1920 });
    expect(fitWithin(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    // never enlarges
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    // extreme aspect never rounds to zero
    expect(fitWithin(20000, 10)).toEqual({ width: 1920, height: 1 });
  });

  it('draws at the capped size and encodes JPEG 0.82', async () => {
    const calls: string[] = [];
    const io: ImageIo = {
      async decode() {
        return { width: 5000, height: 2500 };
      },
      async encode(_file, size, quality) {
        calls.push(`${size.width}x${size.height}@${quality}`);
        return new Blob([new Uint8Array(10)], { type: 'image/jpeg' });
      },
    };
    const r = await resizeImage(new File([new Uint8Array(3)], 'a.png', { type: 'image/png' }), io);
    expect(calls).toEqual(['1920x960@0.82']);
    expect(r).toMatchObject({ width: 1920, height: 960 });
    expect(r.blob.type).toBe('image/jpeg');
  });

  it('video over 200 MB rejected with Indonesian message', () => {
    const big = checkMediaFile({ type: 'video/mp4', size: 200 * 1024 * 1024 + 1, name: 'a.mp4' });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.message.id).toBe('Video terlalu besar. Ukuran paling besar 200 MB.');
    const wrong = checkMediaFile({ type: 'video/quicktime', size: 10, name: 'a.mov' });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.message.id).toContain('MP4');
    expect(checkMediaFile({ type: 'video/mp4', size: 200 * 1024 * 1024, name: 'a.mp4' })).toEqual({ ok: true, kind: 'video' });
    expect(checkMediaFile({ type: 'image/png', size: 5, name: 'a.png' })).toEqual({ ok: true, kind: 'image' });
    expect(checkMediaFile({ type: 'application/pdf', size: 5, name: 'a.pdf' }).ok).toBe(false);
  });

  it('sha256Hex hashes the bytes', async () => {
    expect(await sha256Hex(new Blob(['abc']))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
