import type { IconName } from '@/components/icons';

export type SectionSlug =
  | 'jadwal' | 'khutbah' | 'kajian' | 'rekaman' | 'agenda' | 'pengumuman' | 'kutipan' | 'media'
  | 'layar' | 'tampilan' | 'profil' | 'anggota';

export type Section = { slug: SectionSlug; icon: IconName; group: 'content' | 'mosque' };

/** The mosque sections in sidebar order (labels are `nav.<slug>`, descriptions `desc.<slug>`). */
export const SECTIONS: readonly Section[] = [
  { slug: 'jadwal', icon: 'jadwal', group: 'content' },
  { slug: 'khutbah', icon: 'khutbah', group: 'content' },
  { slug: 'kajian', icon: 'kajian', group: 'content' },
  { slug: 'rekaman', icon: 'rekaman', group: 'content' },
  { slug: 'agenda', icon: 'agenda', group: 'content' },
  { slug: 'pengumuman', icon: 'pengumuman', group: 'content' },
  { slug: 'kutipan', icon: 'kutipan', group: 'content' },
  { slug: 'media', icon: 'media', group: 'content' },
  { slug: 'layar', icon: 'layar', group: 'mosque' },
  { slug: 'tampilan', icon: 'tampilan', group: 'mosque' },
  { slug: 'profil', icon: 'profil', group: 'mosque' },
  { slug: 'anggota', icon: 'anggota', group: 'mosque' },
];

export const isSectionSlug = (s: string): s is SectionSlug => SECTIONS.some((x) => x.slug === s);
