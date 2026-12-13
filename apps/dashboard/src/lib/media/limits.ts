// Limits shared by the browser (before uploading) and the server (which checks everything again).
export const MAX_IMAGE_PX = 1920;
/** A resized JPEG is far smaller; this only bounds what a client may declare. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
/** A recording of a sermon or class (MP3 or M4A). */
export const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
/** The phone-sized copy of a video: the same cap as an original and as the bucket (200 MB). Longer videos are skipped before encoding (see `estimateVariantBytes`). */
export const MAX_VARIANT_BYTES = 200 * 1024 * 1024;
/** What the phone-sized copy of a video is made to: H.264 MP4 inside this box, with AAC audio. */
export const PHONE_VARIANT = { maxWidth: 854, maxHeight: 480, videoBitrate: 1_000_000, audioBitrate: 64_000 } as const;
/** Lifetime of every signed media URL (upload and thumbnails), in seconds. */
export const MEDIA_URL_TTL_S = 900;
