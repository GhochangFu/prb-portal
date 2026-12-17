// A path with no page: status 404 inside the shell, in the language of the path, with no
// technical detail (design §16).
import { languageHref, PageHeader, t } from '@prb/ui';
import { DocumentTitle } from '../components/apply/DocumentTitle';
import { requestShellContext } from '../lib/request-context';

export default async function NotFound() {
  const { lang } = await requestShellContext();
  return (
    <>
      <DocumentTitle parts={[t(lang, 'error.notFoundTitle')]} />
      <PageHeader title={t(lang, 'error.notFoundTitle')} lead={t(lang, 'error.notFoundBody')} />
      <p>
        <a href={languageHref('/', lang)}>{t(lang, 'error.home')}</a>
      </p>
    </>
  );
}
