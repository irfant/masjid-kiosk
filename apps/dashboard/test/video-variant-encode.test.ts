import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mediabunny is stubbed: this covers the decisions makePhoneVariantWithInfo makes (size estimate,
// sound or no sound); the real encode runs in the chrome-encode e2e project.
const m = { duration: 60, hasAudio: true, options: undefined as undefined | { audio: unknown; video: Record<string, unknown> } };

vi.mock('mediabunny', () => ({
  ALL_FORMATS: [],
  BlobSource: class {},
  BufferTarget: class {
    buffer: ArrayBuffer | null = null;
  },
  Mp4OutputFormat: class {},
  Output: class {
    constructor(public o: { target: { buffer: ArrayBuffer | null } }) {}
    get target() {
      return this.o.target;
    }
  },
  Input: class {
    async getPrimaryVideoTrack() {
      return { displayWidth: 1920, displayHeight: 1080 };
    }
    async getPrimaryAudioTrack() {
      return m.hasAudio ? {} : null;
    }
    async computeDuration() {
      return m.duration;
    }
    dispose() {}
  },
  Conversion: {
    async init(o: { output: { target: { buffer: ArrayBuffer | null } }; audio: unknown; video: Record<string, unknown> }) {
      m.options = o;
      return { isValid: true, execute: async () => void (o.output.target.buffer = new ArrayBuffer(8)) };
    },
  },
}));

const { makePhoneVariantWithInfo, estimateVariantBytes, variantTooLong, VariantTooLongError } = await import('@/lib/media/video-variant');
const file = () => new File([new Uint8Array(8)], 'khutbah.mp4', { type: 'video/mp4' });

beforeEach(() => {
  m.duration = 60;
  m.hasAudio = true;
  m.options = undefined;
  vi.stubGlobal('VideoEncoder', { isConfigSupported: async () => ({ supported: true }) });
  vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('phone variant size estimate', () => {
  it('is duration x about 1.07 Mbps, and the cap is 200 MB (about 26 minutes)', () => {
    expect(estimateVariantBytes(60)).toBe(8_025_000);
    expect(variantTooLong(1500)).toBe(false);
    expect(variantTooLong(1600)).toBe(true);
    expect(variantTooLong(3600)).toBe(true);
  });

  it('a video that is too long is skipped before any encoding, with a specific error', async () => {
    m.duration = 3600;
    await expect(makePhoneVariantWithInfo(file())).rejects.toBeInstanceOf(VariantTooLongError);
    expect(m.options).toBeUndefined();
  });
});

describe('phone variant sound', () => {
  it('keeps AAC 64 kbps when the browser can encode it', async () => {
    const r = await makePhoneVariantWithInfo(file());
    expect(r?.silent).toBe(false);
    expect(r?.file.name).toBe('khutbah-phone.mp4');
    expect(m.options?.audio).toMatchObject({ codec: 'aac', bitrate: 64_000 });
    expect(m.options?.video).toMatchObject({ codec: 'avc', width: 852, height: 480, bitrate: 1_000_000 });
  });

  for (const [what, stub] of [['AudioEncoder is missing', undefined], ['AAC is unsupported', { isConfigSupported: async () => ({ supported: false }) }]] as const) {
    it(`still makes the video but says it is silent when ${what}`, async () => {
      vi.stubGlobal('AudioEncoder', stub);
      const r = await makePhoneVariantWithInfo(file());
      expect(r?.silent).toBe(true);
      expect(m.options?.audio).toEqual({ discard: true });
    });
  }

  it('a video without sound is not "silent"', async () => {
    m.hasAudio = false;
    vi.stubGlobal('AudioEncoder', undefined);
    expect((await makePhoneVariantWithInfo(file()))?.silent).toBe(false);
  });
});
