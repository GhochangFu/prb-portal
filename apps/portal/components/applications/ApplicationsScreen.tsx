// The page My applications (R1-23, design 6.4 and 11.1 item 11): 1 card for each drive of the
// candidate, from the candidate summary only, in the order of the answer. The page changes no data.
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { EmptyState, PageHeader, PORTAL_ROUTES, languageHref, t, type Lang } from '@prb/ui';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadApplications } from '../../lib/candidate-api.server';
import { applicationsLogInHref } from '../../lib/application-paths';
import { ApplicationItemCard } from './ApplicationItemCard';

/** The page /applications or /bn/applications. No session: redirect(applicationsLogInHref(lang)). */
export async function applicationsPage(lang: Lang): Promise<ReactElement> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const loaded = await loadApplications(token);
  if (loaded.status !== 'ok') redirect(applicationsLogInHref(lang));
  return <ApplicationsScreen lang={lang} applications={loaded.value.applications} />;
}

export function ApplicationsScreen({
  lang,
  applications,
}: {
  lang: Lang;
  applications: readonly ApplicationListItem[];
}): ReactElement {
  return (
    <>
      {/* With no application, the empty state has its own text. */}
      <div className="rb-inner-head">
        <PageHeader
          title={t(lang, 'nav.applications')}
          {...(applications.length === 0 ? {} : { lead: t(lang, 'applications.intro') })}
        />
      </div>
      {applications.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title={t(lang, 'applications.empty.title')}
          body={t(lang, 'applications.empty.body')}
          action={{
            label: t(lang, 'applications.empty.action'),
            href: languageHref(PORTAL_ROUTES.adverts, lang),
          }}
        />
      ) : (
        <div className="rb-appcards">
          {applications.map((item) => (
            <ApplicationItemCard key={item.driveCode} lang={lang} item={item} />
          ))}
        </div>
      )}
    </>
  );
}
