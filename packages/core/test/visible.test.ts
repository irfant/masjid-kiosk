import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSnapshot, type Snapshot } from '../src/snapshot';
import { visibleAnnouncements, visibleNews } from '../src/visible';

const sample = parseSnapshot(JSON.parse(readFileSync(new URL('../../../fixtures/sample-snapshot.json', import.meta.url), 'utf8')));
const t = (id: string) => ({ id, en: id });
const withContent = (c: Partial<Snapshot['content']>): Snapshot => ({ ...sample, content: { ...sample.content, ...c } });

describe('visibleNews', () => {
  it('news before from and after until is hidden', () => {
    const s = withContent({
      news: [
        { text: t('always') },
        { text: t('later'), from: '2026-11-25T00:00:00Z' },
        { text: t('window'), from: '2026-11-20T00:00:00Z', until: '2026-11-24T00:00:00Z' },
      ],
    });
    expect(visibleNews(s, new Date('2026-11-19T00:00:00Z')).map((x) => x.id)).toEqual(['always']);
    expect(visibleNews(s, new Date('2026-11-22T00:00:00Z')).map((x) => x.id)).toEqual(['always', 'window']);
    expect(visibleNews(s, new Date('2026-11-24T00:00:00Z')).map((x) => x.id)).toEqual(['always']);
    expect(visibleNews(s, new Date('2026-11-25T00:00:00Z')).map((x) => x.id)).toEqual(['always', 'later']);
  });
});

describe('visibleAnnouncements', () => {
  it('announcement windows and screen targeting', () => {
    const s = withContent({
      announcements: [
        { text: t('all'), screens: 'all' },
        { text: t('women'), screens: ['women'] },
        { text: t('expired'), screens: 'all', until: '2026-11-22T10:00:00Z' },
        { text: t('soon'), screens: 'all', from: '2026-11-22T12:00:00Z' },
      ],
    });
    const ids = (key: string, iso: string) => visibleAnnouncements(s, new Date(iso), key).map((a) => a.text.id);
    expect(ids('main', '2026-11-22T09:00:00Z')).toEqual(['all', 'expired']);
    expect(ids('women', '2026-11-22T09:00:00Z')).toEqual(['all', 'women', 'expired']);
    expect(ids('main', '2026-11-22T10:00:00Z')).toEqual(['all']);
    expect(ids('main', '2026-11-22T12:00:00Z')).toEqual(['all', 'soon']);
  });
});
