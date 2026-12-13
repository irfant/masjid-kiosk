/**
 * The bismillah as the pinned source spells it in 1:1.
 *
 * This is the one piece of Quran text committed to the repo (everything else is fetched at build
 * time and never committed). It is from the Tanzil Quran Text (Uthmani, Version 1.1), (C) Tanzil
 * Project, Creative Commons Attribution 3.0, unchanged: https://tanzil.net . The full licence and
 * terms of use are in packages/quran/sources.json under "quran-uthmani.txt".
 */
const B = '\u0628\u0650\u0633\u0652\u0645\u0650\u0020\u0671\u0644\u0644\u0651\u064e\u0647\u0650\u0020\u0671\u0644\u0631\u0651\u064e\u062d\u0652\u0645\u064e\u0670\u0646\u0650\u0020\u0671\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650';

/**
 * The spellings the source uses in front of ayah 1 of surahs other than 1 and 9: the 1:1 text, and
 * (surahs 95 and 97) the same with an extra shadda, U+0651, at index 1. Shared by the data build,
 * which refuses a surah that starts with anything else, and by the phone's reader.
 */
export const BISMILLAH_SPELLINGS: readonly string[] = [B, `${B[0]}ّ${B.slice(1)}`];

/** The bismillah at the start of `ayah1` exactly as the data spells it (so `ayah1.slice(0, prefix.length)`), or null. */
export function bismillahPrefix(ayah1: string): string | null {
  return BISMILLAH_SPELLINGS.find((s) => ayah1.startsWith(s)) ?? null;
}
