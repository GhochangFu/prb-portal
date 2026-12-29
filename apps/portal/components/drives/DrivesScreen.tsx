// The drive list page (R1-13, ux p09): the drives that are open now or open soon, each with the
// result of each eligibility rule against the profile. The result is advisory; the application
// form of R1-14 makes the final check. R1-97 (owner answer Q13 a): 1 card of the full width for
// each drive; the notice of a profile that is not complete stays before the grid, at full width.
import type { DriveListItem } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import {
  Button,
  EmptyState,
  Notice,
  PageHeader,
  PORTAL_ROUTES,
  languageHref,
  pageTitle,
  t,
  type Lang,
} from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadDrives } from '../../lib/candidate-api.server';
import { drivesWithGuide } from '../../lib/guides.server';
import { loadOwnApplications } from '../../lib/own-applications.server';
import { loadAdvertisements } from '../../lib/public-drives.server';
import { PublicList } from './PublicList';
import { DriveCard, sectionNames } from './DriveCard';

/** The title of the page: `Advertisements – WBPRB` (TC-R1-62-36). */
export function drivesMetadata(lang: Lang): Metadata {
  return { title: pageTitle([t(lang, 'drives.title')]) };
}

/**
 * The page /drives or /bn/drives. A visitor, and a session that ended, get the public list (R1-132).
 */
export async function drivesPage(lang: Lang): Promise<ReactElement> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token !== undefined) {
    const [loaded, applications] = await Promise.all([
      loadDrives(token),
      loadOwnApplications(token),
    ]);
    if (loaded.status === 'ok' && applications !== 'unauthorized') {
      const { drives } = loaded.value;
      return (
        <DrivesScreen
          lang={lang}
          drives={drives}
          applications={applications}
          guides={await drivesWithGuide(drives.map(({ driveCode }) => driveCode))}
        />
      );
    }
  }
  return <PublicList lang={lang} data={await loadAdvertisements()} />;
}

export function DrivesScreen({
  lang,
  drives,
  applications = [],
  guides,
}: {
  lang: Lang;
  drives: readonly DriveListItem[];
  /** The applications of the candidate (R1-143). */
  applications?: readonly ApplicationListItem[];
  /** The codes of the drives with a guide "How to apply" (R1-150). */
  guides?: ReadonlySet<string>;
}): ReactElement {
  const own = new Map(applications.map((item) => [item.driveCode, item]));
  // A sent application does not need the profile of today.
  const incomplete = drives.find(
    ({ driveCode, eligibility }) =>
      eligibility.overall === 'profile_incomplete' &&
      (own.get(driveCode)?.state ?? 'draft') === 'draft',
  );
  return (
    <>
      {/* With no drive, the title of the empty state (an h2 after the h1, TC-R1-62-32) says all. The
          lead text says that advertisements are open, so it does not show (R1-97). */}
      <div className="rb-inner-head">
        <PageHeader
          title={t(lang, 'drives.title')}
          {...(drives.length === 0 ? {} : { lead: t(lang, 'drives.intro') })}
        />
      </div>
      {drives.length === 0 ? (
        <EmptyState title={t(lang, 'drives.empty')} headingLevel={2} />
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
          <div className="rb-drive-grid">
            {drives.map((drive) => (
              <DriveCard
                key={drive.driveCode}
                lang={lang}
                drive={drive}
                application={own.get(drive.driveCode)}
                hasGuide={guides?.has(drive.driveCode) ?? false}
              />
            ))}
          </div>
        </div>
      )}
    </>
  );
}
