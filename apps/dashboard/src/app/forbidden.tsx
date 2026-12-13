import { StatusPage } from '@/components/status-page';
import { getServerT } from '@/i18n/server';

/** HTTP 403 from requireMember (forbidden()). */
export default async function Forbidden() {
  const { t } = await getServerT();
  return (
    <StatusPage
      code="403"
      title={t('forbidden.title')}
      body={t('forbidden.body')}
      hint={t('forbidden.hint')}
      action={{ href: '/', label: t('forbidden.home') }}
    />
  );
}
