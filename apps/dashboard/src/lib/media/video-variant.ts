// Browser-only: makes the phone-sized copy of an uploaded video with WebCodecs, through Mediabunny
// (loaded lazily, so no other page carries it). Nothing here touches the server or the network.
import { MAX_VARIANT_BYTES, PHONE_VARIANT } from './limits';

/** H.264 Constrained Baseline, level 3.1: plays on every phone, and a level that fits 854 x 480. */
const AVC_CODEC = 'avc1.42001f';

/** The largest size inside 854 x 480 that keeps the aspect ratio, never enlarges, and is even (H.264 needs it). */
export function variantSize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, PHONE_VARIANT.maxWidth / width, PHONE_VARIANT.maxHeight / height);
  const even = (n: number) => Math.max(2, Math.floor((n * k) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** About 1.07 Mbps in all (video 1 Mbps, audio 64 kbps, a little container overhead), as bytes for a video of this length. */
export const estimateVariantBytes = (durationS: number): number => Math.ceil((durationS * 1_070_000) / 8);

/** Would the phone-sized copy of a video this long go over the size cap? */
export const variantTooLong = (durationS: number): boolean => estimateVariantBytes(durationS) > MAX_VARIANT_BYTES;

/** Thrown (before any encoding) when the video is too long for its phone copy to stay under the cap. */
export class VariantTooLongError extends Error {}

const AAC_CODEC = 'mp4a.40.2';

/** Can this browser encode AAC audio (WebCodecs `AudioEncoder`)? */
export async function canEncodeAac(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  try {
    const s = await AudioEncoder.isConfigSupported({ codec: AAC_CODEC, sampleRate: 48000, numberOfChannels: 2, bitrate: PHONE_VARIANT.audioBitrate });
    return s.supported === true;
  } catch {
    return false;
  }
}

/** Whether this browser can encode H.264 (WebCodecs `VideoEncoder`) for a phone-sized video. */
export async function canMakePhoneVariant(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    const s = await VideoEncoder.isConfigSupported({
      codec: AVC_CODEC,
      width: PHONE_VARIANT.maxWidth,
      height: PHONE_VARIANT.maxHeight,
      bitrate: PHONE_VARIANT.videoBitrate,
    });
    return s.supported === true;
  } catch {
    return false;
  }
}

/**
 * The phone-sized copy of `file`: an H.264 MP4 of at most 854 x 480 (aspect kept), about 1 Mbps
 * video and AAC 64 kbps audio, named `<name>-phone.mp4`. `onProgress` gets 0..1. `silent` is true
 * when the video has sound but this browser cannot encode AAC, so the copy has none.
 *
 * Returns `null` when this browser cannot make one: no `VideoEncoder`, no H.264 encoding, or a
 * source video it cannot read. Throws `VariantTooLongError` when the estimated copy would exceed
 * the size cap. The caller then keeps only the original.
 */
export async function makePhoneVariantWithInfo(file: File, onProgress?: (fraction: number) => void): Promise<{ file: File; silent: boolean } | null> {
  if (!(await canMakePhoneVariant())) return null;

  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    if (variantTooLong(await input.computeDuration())) throw new VariantTooLongError();
    const size = variantSize(track.displayWidth, track.displayHeight);
    const hasSound = (await input.getPrimaryAudioTrack()) !== null;
    const silent = hasSound && !(await canEncodeAac());

    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({
      input,
      output,
      showWarnings: false,
      video: { codec: 'avc', width: size.width, height: size.height, fit: 'fill', bitrate: PHONE_VARIANT.videoBitrate },
      audio: silent ? { discard: true } : { codec: 'aac', bitrate: PHONE_VARIANT.audioBitrate },
    });
    if (!conversion.isValid) return null;
    if (onProgress) conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer) return null;
    return { file: new File([target.buffer], `${file.name.replace(/\.[^.]+$/, '')}-phone.mp4`, { type: 'video/mp4' }), silent };
  } finally {
    input.dispose();
  }
}

/** `makePhoneVariantWithInfo`, giving just the file. */
export async function makePhoneVariant(file: File, onProgress?: (fraction: number) => void): Promise<File | null> {
  return (await makePhoneVariantWithInfo(file, onProgress))?.file ?? null;
}
