// The band after the title of the dashboard (R1-97 Task B3): the next action of the candidate with 1
// primary link. When the applications are not known, it says so and has no link.
import { Button, formatNumber, type Lang, languageHref, PORTAL_ROUTES, t } from '@prb/ui';
import type { ReactElement } from 'react';
import { actionHref } from '../../lib/application-paths';
import { startHref } from '../../lib/drive-paths';
import { sectionNames } from '../drives/DriveCard';
import { keepTogether } from '../home/texts';
import type { DashboardData } from './data';
import type { NextAction } from './next-action';

interface Band {
  heading: string;
  text?: string | undefined;
  progress?: { done: number; total: number } | undefined;
  link: string;
  href: string;
  /** The name of the drive, for a screen reader. */
  of?: string | undefined;
}

function draftBand(lang: Lang, data: DashboardData, driveCode: string, name: string): Band {
  const band = {
    heading: t(lang, 'dashboard.next.heading', { name }),
    link: t(lang, 'dashboard.next.continue'),
    of: name,
  };
  if (data.draft?.status !== 'ok') {
    // The application page finds the step itself, so the link works.
    return {
      ...band,
      text: t(lang, 'dashboard.next.noProgress'),
      href: startHref(driveCode, lang),
    };
  }
  const { done, total, nextLabel, nextHref } = data.draft.value;
  return {
    ...band,
    text: t(lang, 'dashboard.next.nextStep', { step: nextLabel }),
    progress: { done, total },
    href: nextHref,
  };
}

/** true when the data says that no advertisement is open; false when it is not known. */
function nothingOpen({ clock, drives }: DashboardData): boolean {
  if (clock.status === 'ok') return clock.value.drives.every((drive) => drive.window !== 'open');
  return drives.status === 'ok' && drives.value.every((drive) => drive.window !== 'open');
}

function bandOf(lang: Lang, data: DashboardData, action: NextAction): Band | null {
  const applications = data.applications.status === 'ok' ? data.applications.value : [];
  const adverts = {
    link: t(lang, 'applications.empty.action'),
    href: languageHref(PORTAL_ROUTES.adverts, lang),
  };
  switch (action.kind) {
    case 'none':
      return null;
    case 'draft': {
      const { driveCode } = action;
      const item = applications.find((one) => one.driveCode === driveCode);
      return draftBand(lang, data, driveCode, item?.names[lang] ?? driveCode);
    }
    case 'profile':
      return {
        heading: t(lang, 'dashboard.next.profile'),
        text: t(lang, 'dashboard.next.nextStep', { step: sectionNames([action.section], lang) }),
        link: t(lang, 'dashboard.next.profileAction'),
        href: `${languageHref(PORTAL_ROUTES.profile, lang)}?edit=${action.section}#${action.section}`,
      };
    case 'edit': {
      const item = applications.find(
        ({ nextAction }) => nextAction.kind === 'download' && nextAction.edit === action.href,
      );
      const name = item?.names[lang];
      return {
        heading: t(lang, 'dashboard.next.edit'),
        text: name,
        link: t(lang, 'applications.action.edit'),
        href: actionHref(action.href, lang),
        of: name,
      };
    }
    case 'start': {
      // The list shows the result of each rule before the start, so the link goes to the list.
      const drives = data.drives.status === 'ok' ? data.drives.value : [];
      const drive = drives.find((one) => one.driveCode === action.driveCode);
      const name = drive?.names[lang] ?? action.driveCode;
      return { heading: t(lang, 'dashboard.next.start', { name }), ...adverts };
    }
    case 'adverts':
      return {
        heading: t(lang, nothingOpen(data) ? 'drives.empty' : 'dashboard.next.adverts'),
        ...adverts,
      };
  }
}

export function NextActionBand({
  lang,
  data,
  action,
}: {
  lang: Lang;
  data: DashboardData;
  action: NextAction;
}): ReactElement {
  const band = bandOf(lang, data, action);
  if (band === null) {
    return (
      <section className="rb-dash-next">
        <p>{t(lang, 'dashboard.next.unavailable')}</p>
      </section>
    );
  }
  const { progress } = band;
  return (
    <section className="rb-dash-next" aria-labelledby="dash-next">
      <div>
        <h2 id="dash-next">{keepTogether(band.heading)}</h2>
        {band.text === undefined ? null : <p>{keepTogether(band.text)}</p>}
        {progress === undefined ? null : (
          <div className="rb-dash-progress">
            {/* The text beside the bar says the same. */}
            <progress max={progress.total} value={progress.done} aria-hidden="true" />
            <span>
              {t(lang, 'dashboard.next.progress', {
                done: formatNumber(progress.done, lang),
                total: formatNumber(progress.total, lang),
              })}
            </span>
          </div>
        )}
      </div>
      <Button variant="primary" href={band.href}>
        <span>
          {band.link}
          {band.of === undefined ? null : <span className="rb-sr">{`: ${band.of}`}</span>}
        </span>
      </Button>
    </section>
  );
}
