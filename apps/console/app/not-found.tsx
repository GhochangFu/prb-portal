// A path with no page: status 404 inside the console shell, with no technical detail (§16).
import { PageHeader, t } from '@prb/ui';

export default function NotFound() {
  return (
    <>
      <PageHeader title={t('en', 'error.notFoundTitle')} lead={t('en', 'error.notFoundBody')} />
      <p>
        <a href="/">{t('en', 'error.home')}</a>
      </p>
    </>
  );
}
