import type { T } from '@/i18n';
import { Icon } from './icons';

/**
 * The live TV page of this mosque (the hub's screen bundle served by /preview/<id>/tv), in a
 * 16:9 frame. The bundle scales its 1920 x 1080 layout to the frame.
 */
export function TvPreview({ mosqueId, screenKey, name, t }: { mosqueId: string; screenKey: string; name: string; t: T }) {
  const src = `/preview/${mosqueId}/tv?screen=${encodeURIComponent(screenKey)}`;
  return (
    <div>
      <div data-slot="tv-preview" className="aspect-video w-full overflow-hidden rounded-2xl border border-line bg-indigo-deep">
        <iframe src={src} title={t('tv.frame', { name })} loading="lazy" className="block size-full border-0" />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <p className="text-ink-muted">{t('tv.help')}</p>
        <a href={src} target="_blank" rel="noopener" className="link inline-flex items-center gap-1.5">
          {t('tv.open')}
          <Icon name="arrow" className="size-4" />
        </a>
      </div>
    </div>
  );
}
