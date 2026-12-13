import { z } from 'zod';
import { PRAYER_KEYS } from './types';
import { ThemeSchema } from './theme';

const timeHM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM');
const dateYMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD').refine(
  (s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  },
  'not a real calendar date',
);
const isoTimestamp = z.string().datetime({ offset: true });

// Intl.supportedValuesOf is missing before iOS 15.4 and Chrome 99; the phone page parses snapshots on
// those browsers too, so there the hub's already-validated timezone is trusted.
const knownTimezones =
  typeof Intl.supportedValuesOf === 'function' ? new Set(Intl.supportedValuesOf('timeZone')) : null;
const timezone = z.string().refine((tz) => knownTimezones === null || knownTimezones.has(tz), 'unknown IANA timezone');

const lang = z.enum(['id', 'en']);
const localText = z.object({ id: z.string(), en: z.string() });
const prayerKey = z.enum(PRAYER_KEYS);

const iqamahRule = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('after'), minutes: z.number().int().min(0) }),
  z.object({ mode: z.literal('fixed'), time: timeHM }),
]);

const quiet = z.object({
  dailyMinutes: z.number().int().min(0).default(8),
  jumuahMinutes: z.number().int().min(0).default(40),
  tarawihMinutes: z.number().int().min(0).default(75),
  special: z
    .array(z.object({ date: dateYMD, time: timeHM, minutes: z.number().int().min(0), label: localText }))
    .default([]),
});

export const SnapshotSchema = z.object({
  version: z.number().int(),
  mosque: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    place: z.string(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    timezone,
    logo: z.string().optional(),
  }),
  languages: z.object({ primary: lang, secondary: lang.optional() }),
  prayer: z.object({
    method: z.literal('kemenag'),
    adjustments: z.record(prayerKey, z.number()).default({}),
    overrides: z
      .array(z.object({ date: dateYMD, times: z.record(prayerKey, timeHM) }))
      .default([]),
    hijriOffset: z.union([z.literal(-1), z.literal(0), z.literal(1)]).default(0),
  }),
  iqamah: z.object({
    subuh: iqamahRule,
    dzuhur: iqamahRule,
    ashar: iqamahRule,
    maghrib: iqamahRule,
    isya: iqamahRule,
  }),
  jumuah: z.object({ time: timeHM }),
  quiet: quiet.default({}),
  screens: z.array(z.object({ id: z.string().min(1), name: localText })),
  content: z.object({
    sermon: z
      .object({ date: dateYMD, title: localText, khatib: z.string(), imam: z.string() })
      .optional(),
    classes: z.array(
      z.object({
        day: z.number().int().min(0).max(6),
        slot: localText,
        title: localText,
        teacher: z.string(),
      }),
    ),
    events: z.array(z.object({ start: isoTimestamp, title: localText, place: localText })),
    announcements: z.array(
      z.object({
        text: localText,
        screens: z.union([z.literal('all'), z.array(z.string())]),
        from: isoTimestamp.optional(),
        until: isoTimestamp.optional(),
      }),
    ),
    quotes: z.array(
      z.object({
        kind: z.enum(['verse', 'hadith']),
        ar: z.string(),
        text: localText,
        ref: localText,
      }),
    ),
    news: z.array(z.object({ text: localText, from: isoTimestamp.optional(), until: isoTimestamp.optional() })),
    /** Recordings for the phone page (served from /media). */
    audio: z
      .array(
        z.object({
          file: z.string().regex(/\.(mp3|m4a)$/i, 'an audio file must be .mp3 or .m4a'),
          title: localText,
          speaker: z.string(),
          date: dateYMD.optional(),
          kind: z.enum(['sermon', 'class', 'other']),
          durationS: z.number().positive().optional(),
          bytes: z.number().int().nonnegative(),
        }),
      )
      .default([]),
    /** The TV's photo rotation. A `video` item is a muted, looping .mp4 (ruling R24). */
    photos: z.array(
      z
        .object({
          kind: z.enum(['image', 'video']).default('image'),
          file: z.string().min(1),
          name: z.string(),
          place: localText,
          credit: z.string(),
          licence: z.string(),
          /** A small H.264 copy for phones; only a video item has one. */
          phone: z.string().regex(/\.mp4$/i, 'a phone variant must be an .mp4 file').optional(),
        })
        .refine((p) => p.kind !== 'video' || /\.mp4$/i.test(p.file), {
          message: 'a video item must be an .mp4 file',
          path: ['file'],
        })
        .refine((p) => p.phone === undefined || p.kind === 'video', {
          message: 'only a video item can have a phone variant',
          path: ['phone'],
        }),
    ),
  }),
  theme: ThemeSchema,
});

export type Snapshot = z.infer<typeof SnapshotSchema>;

/** Validates untrusted JSON into a Snapshot. Throws a ZodError when invalid. */
export function parseSnapshot(json: unknown): Snapshot {
  return SnapshotSchema.parse(json);
}
