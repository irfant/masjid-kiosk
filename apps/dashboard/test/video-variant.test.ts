import { afterEach, describe, expect, it, vi } from 'vitest';
import { canMakePhoneVariant, makePhoneVariant, variantSize } from '@/lib/media/video-variant';

const file = () => new File([new Uint8Array(8)], 'khutbah.mp4', { type: 'video/mp4' });

afterEach(() => vi.unstubAllGlobals());

describe('makePhoneVariant', () => {
  it('returns null without VideoEncoder', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    expect(await makePhoneVariant(file())).toBeNull();
    expect(await canMakePhoneVariant()).toBe(false);
  });

  it('returns null when H.264 is unsupported', async () => {
    const isConfigSupported = vi.fn(async () => ({ supported: false }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });
    const progress = vi.fn();
    expect(await makePhoneVariant(file(), progress)).toBeNull();
    expect(isConfigSupported).toHaveBeenCalledWith(expect.objectContaining({ codec: expect.stringMatching(/^avc1\./), bitrate: 1_000_000 }));
    expect(progress).not.toHaveBeenCalled();
  });

  it('returns null when asking the encoder throws', async () => {
    vi.stubGlobal('VideoEncoder', { isConfigSupported: async () => Promise.reject(new Error('boom')) });
    expect(await makePhoneVariant(file())).toBeNull();
  });
});

describe('variantSize', () => {
  it('fits 854 x 480, keeps the aspect ratio, never enlarges and is always even', () => {
    expect(variantSize(1920, 1080)).toEqual({ width: 852, height: 480 });
    expect(variantSize(3840, 2160)).toEqual({ width: 852, height: 480 });
    expect(variantSize(1080, 1920)).toEqual({ width: 270, height: 480 });
    expect(variantSize(640, 360)).toEqual({ width: 640, height: 360 });
    expect(variantSize(641, 361)).toEqual({ width: 640, height: 360 });
    for (const [w, h] of [[1280, 720], [1000, 1000], [4000, 3001], [20, 10]] as const) {
      const s = variantSize(w, h);
      expect(s.width % 2).toBe(0);
      expect(s.height % 2).toBe(0);
      expect(s.width).toBeLessThanOrEqual(854);
      expect(s.height).toBeLessThanOrEqual(480);
    }
  });
});
