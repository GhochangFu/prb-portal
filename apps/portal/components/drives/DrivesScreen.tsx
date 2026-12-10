// The drive list page (R1-13, ux p09): the drives that are open now or open soon, each with the
// result of each eligibility rule against the profile. The result is advisory; the application
// form of R1-14 makes the final check.
import type { DriveListItem } from '@prb/eligibility';
import {
  Button,
  EmptyState,
  Notice,
  PageHeader,
  PORTAL_ROUTES,
  languageHref,
  t,
  type Lang,
} from '@prb/ui';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadDrives } from '../../lib/candidate-api.server';
import { drivesLogInHref } from '../../lib/drive-paths';
import { DriveCard, sectionNames } from './DriveCard';

/** The page /drives or /bn/drives. No session: redirect(drivesLogInHref(lang)). */
export async function drivesPage(lang: Lang): Promise<ReactElement> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const loaded = await loadDrives(token);
  if (loaded.status !== 'ok') redirect(drivesLogInHref(lang));
  return <DrivesScreen lang={lang} drives={loaded.value.drives} />;
}

export function DrivesScreen({
  lang,
  drives,
}: {
  lang: Lang;
  drives: readonly DriveListItem[];
}): ReactElement {
  const incomplete = drives.find((drive) => drive.eligibility.overall === 'profile_incomplete');
  return (
    <>
      {/* With no drive, the lead text goes into the empty state under its title. */}
      <PageHeader
        title={t(lang, 'drives.title')}
        {...(drives.length === 0 ? {} : { lead: t(lang, 'drives.intro') })}
      />
      {drives.length === 0 ? (
        <EmptyState title={t(lang, 'drives.empty')} body={t(lang, 'drives.intro')} />
      ) : (
        <div className="rb-stack">
          {incomplete === undefined ? null : (
            <Notice tone="warning">
              <p>
                {t(lang, 'drives.profileIncomplete', {
                  sections: sectionNames(incomplete.eligibility.missingSections, lang),
                })}
              </p>
              <p>
                <Button variant="secondary" href={languageHref(PORTAL_ROUTES.profile, lang)}>
                  {t(lang, 'drives.completeProfile')}
                </Button>
              </p>
            </Notice>
          )}
          {drives.map((drive) => (
            <DriveCard key={drive.driveCode} lang={lang} drive={drive} />
          ))}
        </div>
      )}
    </>
  );
}
