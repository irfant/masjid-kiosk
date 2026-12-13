'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import { isOnline } from '@/lib/online';
import { addScreen, claimDevice, renameScreen, revokeDevice } from '@/lib/screens/actions';
import type { DeviceItem, ScreenItem } from '@/lib/screens/data';
import { clockStateOf, versionStatus, type ClockState } from '@/lib/screens/display';
import type { SaveResult } from '@/lib/save-result';
import { ActionToast, type Notice } from './action-toast';
import { ConfirmPanel, focusLater } from './confirm-panel';
import { Field, SectionCard } from './form-bits';
import { Icon } from './icons';
import { SaveToast } from './save-toast';

type Props = {
  lang: Lang;
  mosqueId: string;
  tz: string;
  screens: ScreenItem[];
  devices: DeviceItem[];
  published: number;
  /** Phones on the mosque Wi-Fi at the hub's latest heartbeat; null when it reported none. */
  phones: number | null;
  /** Owners and platform admins; editors see everything read-only. */
  canManage: boolean;
  /** Render time, so online/offline matches the server's view. */
  now: number;
};

const failed = (): Notice => ({ ok: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });

const CLOCK_STYLE: Record<ClockState, string> = {
  trusted: 'bg-ok-wash text-ok',
  unverified: 'bg-turmeric-wash text-soga',
  untrusted: 'bg-danger-wash text-danger',
  unknown: 'bg-chalk text-ink-muted ring-1 ring-line ring-inset',
};

/** The Layar page body: screens (add, rename), pairing a new hub, and the devices table. */
export function ScreensManager({ lang, mosqueId, tz, screens, devices, published, phones, canManage, now }: Props) {
  const t = getT(lang);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [save, setSave] = useState<SaveResult | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [newName, setNewName] = useState({ id: '', en: '' });
  const [rename, setRename] = useState({ id: '', en: '' });
  const [code, setCode] = useState('');
  const [screenKey, setScreenKey] = useState(screens[0]?.key ?? '');
  const ids = { add: useId(), pair: useId() };
  const screenName = (s: ScreenItem) => (lang === 'en' && s.name_en) || s.name_id;
  const nameOfScreen = (id: string | null) => {
    const s = screens.find((x) => x.id === id);
    return s ? screenName(s) : t('screens.unassigned');
  };
  const deviceName = (d: DeviceItem) => d.name || t(d.role === 'hub' ? 'screens.hub' : 'screens.player');

  function runSave(fn: () => Promise<SaveResult>, after: () => void) {
    start(async () => {
      try {
        const r = await fn();
        setSave(r);
        if (r.ok || r.saved) {
          after();
          router.refresh();
        }
      } catch {
        setNotice(failed());
      }
    });
  }

  function runAction(fn: () => Promise<Notice>, after: () => void) {
    start(async () => {
      try {
        const r = await fn();
        setNotice(r);
        if (r.ok) {
          after();
          router.refresh();
        }
      } catch {
        setNotice(failed());
      }
    });
  }

  const devicesByScreen = (id: string) => devices.filter((d) => d.screen_id === id).length;

  return (
    <div className="grid gap-6 lg:gap-8">
      <SectionCard id="screens-list-title" title={t('layar.screensTitle')} help={t('layar.screensHelp')}>
        {screens.length === 0 ? (
          <p className="text-ink-muted">{t('layar.screensNone')}</p>
        ) : (
          <ul aria-label={t('layar.screensList')} className="divide-y divide-line border-y border-line">
            {screens.map((s) => (
              <li key={s.id} data-screen-key={s.key} className="py-3">
                {renaming === s.id ? (
                  <form
                    className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                    onSubmit={(e) => {
                      e.preventDefault();
                      runSave(() => renameScreen({ mosqueId, screenId: s.id, nameId: rename.id, nameEn: rename.en }), () => setRenaming(null));
                    }}
                  >
                    <Field id={`rn-id-${s.id}`} label={t('layar.nameId')}>
                      {(p) => <input {...p} className="field" value={rename.id} maxLength={60} required onChange={(e) => setRename({ ...rename, id: e.target.value })} />}
                    </Field>
                    <Field id={`rn-en-${s.id}`} label={t('layar.nameEn')}>
                      {(p) => <input {...p} className="field" value={rename.en} maxLength={60} onChange={(e) => setRename({ ...rename, en: e.target.value })} />}
                    </Field>
                    <div className="flex gap-2">
                      <button type="submit" className="btn-primary" disabled={pending}>
                        {t('layar.renameSave')}
                      </button>
                      <button type="button" className="btn-secondary" disabled={pending} onClick={() => setRenaming(null)}>
                        {t('layar.cancel')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <p className="font-semibold [overflow-wrap:anywhere]">{screenName(s)}</p>
                      <p className="text-sm text-ink-muted">
                        <span className="font-mono">{t('layar.key', { key: s.key })}</span> · {t('layar.deviceCount', { n: devicesByScreen(s.id) })}
                      </p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        className="btn-secondary"
                        aria-label={t('layar.renameOf', { name: screenName(s) })}
                        onClick={() => {
                          setRename({ id: s.name_id, en: s.name_en });
                          setRenaming(s.id);
                        }}
                      >
                        {t('layar.rename')}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {canManage && (
          <form
            aria-labelledby={ids.add}
            className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-start"
            onSubmit={(e) => {
              e.preventDefault();
              runSave(() => addScreen({ mosqueId, nameId: newName.id, nameEn: newName.en }), () => setNewName({ id: '', en: '' }));
            }}
          >
            <h3 id={ids.add} className="font-bold sm:col-span-3 sm:mb-1">
              {t('layar.addTitle')}
            </h3>
            <Field id="f-screen-name" label={t('layar.nameId')} hint={t('layar.nameHint')}>
              {(p) => <input {...p} className="field" value={newName.id} maxLength={60} required onChange={(e) => setNewName({ ...newName, id: e.target.value })} />}
            </Field>
            <Field id="f-screen-name-en" label={t('layar.nameEn')}>
              {(p) => <input {...p} className="field" value={newName.en} maxLength={60} onChange={(e) => setNewName({ ...newName, en: e.target.value })} />}
            </Field>
            <button type="submit" className="btn-primary sm:mt-[1.625rem]" disabled={pending}>
              <Icon name="plus" className="size-5" />
              {pending ? t('layar.adding') : t('layar.add')}
            </button>
          </form>
        )}
      </SectionCard>

      {canManage && (
        <SectionCard id={ids.pair} title={t('layar.pairTitle')} help={t('layar.pairHelp')}>
          {screens.length === 0 ? (
            <p className="text-ink-muted">{t('layar.noScreens')}</p>
          ) : (
            <form
              className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-start"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(() => claimDevice({ mosqueId, code, screenKey }), () => setCode(''));
              }}
            >
              <Field id="f-pair-code" label={t('layar.code')} hint={t('layar.codeHint')}>
                {(p) => (
                  <input
                    {...p}
                    className="field num font-mono text-xl tracking-[0.2em] uppercase"
                    value={code}
                    required
                    maxLength={9}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                )}
              </Field>
              <Field id="f-pair-screen" label={t('layar.screen')}>
                {(p) => (
                  <select {...p} className="field" value={screenKey} onChange={(e) => setScreenKey(e.target.value)}>
                    {screens.map((s) => (
                      <option key={s.key} value={s.key}>
                        {screenName(s)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <button type="submit" className="btn-primary sm:mt-[1.625rem]" disabled={pending}>
                {pending ? t('layar.pairing') : t('layar.pair')}
              </button>
            </form>
          )}
        </SectionCard>
      )}

      <SectionCard id="devices-title" title={t('layar.devicesTitle')} help={t('layar.devicesHelp')}>
        <p className="mb-4 font-semibold" data-phones>
          {t('layar.phones', { n: phones ?? '—' })}
          <span className="mt-0.5 block text-sm font-normal text-ink-muted">{t('layar.phonesHelp')}</span>
        </p>
        {devices.length === 0 ? (
          <p className="text-ink-muted">{t('layar.devicesNone')}</p>
        ) : (
          <div role="region" aria-label={t('layar.devicesTable')} tabIndex={0} className="-mx-1 overflow-x-auto px-1 pb-1">
            <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
              <caption className="sr-only">{t('layar.devicesTable')}</caption>
              <thead>
                <tr className="border-b border-line-strong text-xs tracking-wide text-ink-muted uppercase">
                  <th scope="col" className="py-2 pr-4 font-semibold">{t('layar.col.device')}</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">{t('layar.col.screen')}</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">{t('layar.col.status')}</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">{t('layar.col.version')}</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">{t('layar.col.software')}</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">{t('layar.col.clock')}</th>
                  {canManage && <th scope="col" className="py-2 font-semibold"><span className="sr-only">{t('layar.col.actions')}</span></th>}
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => {
                  const online = isOnline(d, new Date(now));
                  const clock = clockStateOf(d.health);
                  const vs = versionStatus(d.last_version, published);
                  const nameId = `dev-${d.id}`;
                  return (
                    <tr key={d.id} data-device-id={d.id} className="border-b border-line align-top">
                      <th scope="row" id={nameId} className="py-3 pr-4 font-semibold">
                        {deviceName(d)}
                        {d.paired_at && <span className="block text-xs font-normal text-ink-muted">{t('layar.pairedAt', { when: formatDateTime(new Date(d.paired_at), tz, lang) })}</span>}
                      </th>
                      <td className="py-3 pr-4">{nameOfScreen(d.screen_id)}</td>
                      <td className="py-3 pr-4">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${online ? 'bg-ok-wash text-ok' : 'bg-chalk text-ink-muted ring-1 ring-line ring-inset'}`}>
                          <span aria-hidden="true" className={`size-2 rounded-full ${online ? 'bg-ok' : 'bg-line-strong'}`} />
                          {online ? t('screens.online') : t('screens.offline')}
                        </span>
                        <span className="mt-1 block text-xs text-ink-muted">
                          {d.last_heartbeat_at ? t('screens.lastSeen', { when: formatDateTime(new Date(d.last_heartbeat_at), tz, lang) }) : t('screens.neverSeen')}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <span className={vs === 'behind' ? 'font-semibold text-soga' : ''}>
                          {vs === 'none' ? t('layar.version.none') : vs === 'current' ? t('layar.version.current', { v: d.last_version! }) : t('layar.version.behind', { v: d.last_version!, latest: published })}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">{d.software_version ?? t('layar.software.unknown')}</td>
                      <td className="py-3 pr-4">
                        <span data-clock={clock} className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${CLOCK_STYLE[clock]}`}>
                          {t(`layar.clock.${clock}`)}
                        </span>
                        {clock !== 'unknown' && <span className="mt-1 block max-w-[16rem] text-xs text-ink-muted">{t(`layar.clock.${clock}Help`)}</span>}
                      </td>
                      {canManage && (
                        <td className="py-3">
                          {confirming === d.id ? (
                            <ConfirmPanel
                              id={nameId}
                              className="w-72"
                              title={t('layar.revokeTitle', { name: deviceName(d) })}
                              warn={t('layar.revokeWarn')}
                              confirmLabel={pending ? t('layar.revoking') : t('layar.revokeYes')}
                              cancelLabel={t('layar.cancel')}
                              pending={pending}
                              onConfirm={() =>
                                runAction(
                                  () => revokeDevice({ mosqueId, deviceId: d.id }),
                                  () => {
                                    setConfirming(null);
                                    focusLater('devices-title');
                                  },
                                )
                              }
                              onCancel={() => {
                                setConfirming(null);
                                focusLater(`revoke-${d.id}`);
                              }}
                            />
                          ) : (
                            <button id={`revoke-${d.id}`} type="button" className="btn-secondary whitespace-nowrap" aria-describedby={nameId} onClick={() => setConfirming(d.id)}>
                              {t('layar.revoke')}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SaveToast result={save} lang={lang} onClose={() => setSave(null)} />
      <ActionToast result={notice} lang={lang} onClose={() => setNotice(null)} />
    </div>
  );
}
