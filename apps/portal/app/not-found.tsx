// A path with no page: status 404 inside the shell, in the language of the path, with no
// technical detail (design §16).
import { languageHref, t } from '@prb/ui';
import { requestShellContext } from '../lib/request-context';

export default async function NotFound() {
  const { lang } = await requestShellContext();
  return (
    <div className="rb-pagehead">
      <div>
        <h1>{t(lang, 'error.notFoundTitle')}</h1>
        <p className="rb-pagehead-lead">{t(lang, 'error.notFoundBody')}</p>
        <p>
          <a href={languageHref('/', lang)}>{t(lang, 'error.home')}</a>
        </p>
      </div>
    </div>
  );
}
