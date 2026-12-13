import { StatusPage } from '@/components/status-page';
import { getServerT } from '@/i18n/server';

export default async function NotFound() {
  const { t } = await getServerT();
  return <StatusPage code="404" title={t('notFound.title')} body={t('notFound.body')} action={{ href: '/', label: t('section.back') }} />;
}
