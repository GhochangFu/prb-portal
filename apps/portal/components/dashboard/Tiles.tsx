// The 4 tiles of the dashboard (R1-97 Task B3): the last date, the profile, the applications and the
// admit cards. Each tile is 1 link, and its link works also when its data is not available.
import { timeLeftOf } from '@prb/eligibility';
import {
  formatDateTime,
  formatNumber,
  Icon,
  type IconName,
  type Lang,
  languageHref,
  PORTAL_ROUTES,
  t,
} from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { keepTogether, timeLeftText } from '../home/texts';
import type { DashboardData } from './data';
import { openDrivesOf } from './drives';
import type { NextAction } from './next-action';
import { DateMark } from './texts';

/** A value with a small line, or a sentence in place of the 2. */
type Content = { value: string; note: ReactNode } | { text: string };

function Tile({
  href,
  label,
  icon,
  done = false,
  content,
}: {
  href: string;
  label: string;
  icon: IconName;
  done?: boolean;
  content: Content;
}): ReactElement {
  // The spaces between the parts are in the accessible name of the link.
  return (
    <li>
      <a className="rb-dash-card" href={href}>
        <span className="rb-dash-card-body">
          <span className="rb-dash-card-label">{label}</span>{' '}
          {'text' in content ? (
            <span className="rb-dash-card-text">{content.text}</span>
          ) : (
            <>
              <span className="rb-dash-card-value">{content.value}</span>{' '}
              <span className="rb-dash-card-note">{content.note}</span>
            </>
          )}
        </span>
        <span className="rb-dash-card-icon" data-done={done ? '' : undefined}>
          <Icon name={icon} />
        </span>
      </a>
    </li>
  );
}

/** The drive of the next action, else the open drive that closes first. */
function lastDateContent(lang: Lang, data: DashboardData, action: NextAction): Content {
  if (data.clock.status === 'failed') return { text: t(lang, 'dashboard.tile.unavailable') };
  const open = openDrivesOf(data);
  const wanted = 'driveCode' in action ? action.driveCode : undefined;
  const drive = open.find((one) => one.driveCode === wanted) ?? open[0];
  const left =
    drive === undefined
      ? null
      : timeLeftOf(drive.closesAtInstant, new Date(data.clock.value.nowMs));
  if (drive === undefined || left === null) return { text: t(lang, 'dashboard.tile.noDate') };
  return {
    value: t(lang, 'dashboard.tile.timeLeft', { time: timeLeftText(lang, left) }),
    // The name: more than 1 drive can be open, and the band does not always name one.
    note: (
      <>
        {`${keepTogether(drive.names[lang])}: `}
        <DateMark at={drive.closesAtInstant}>{formatDateTime(drive.closesAt, lang)}</DateMark>
      </>
    ),
  };
}

function profileContent(lang: Lang, { profile }: DashboardData): Content {
  if (profile.status === 'failed') return { text: t(lang, 'dashboard.tile.unavailable') };
  return {
    value: t(lang, 'dashboard.tile.profileCount', {
      done: formatNumber(profile.value.complete, lang),
      total: formatNumber(profile.value.total, lang),
    }),
    note: t(lang, 'dashboard.tile.profileNote'),
  };
}

function applicationsContent(lang: Lang, { applications }: DashboardData): Content {
  if (applications.status === 'failed') return { text: t(lang, 'dashboard.tile.unavailable') };
  const items = applications.value;
  if (items.length === 0) return { text: t(lang, 'applications.empty.title') };
  // Each application that is sent has a number, also when it is held or cancelled.
  const submitted = items.filter((item) => item.applicationNo !== null).length;
  const drafts = items.filter((item) => item.state === 'draft').length;
  return {
    value: formatNumber(items.length, lang),
    note: t(lang, 'dashboard.tile.applicationsCount', {
      drafts: formatNumber(drafts, lang),
      submitted: formatNumber(submitted, lang),
    }),
  };
}

export function Tiles({
  lang,
  data,
  action,
}: {
  lang: Lang;
  data: DashboardData;
  action: NextAction;
}): ReactElement {
  const { profile } = data;
  return (
    <ul className="rb-dash">
      <Tile
        href={languageHref(PORTAL_ROUTES.adverts, lang)}
        label={t(lang, 'dashboard.tile.lastDate')}
        icon="calendar"
        content={lastDateContent(lang, data, action)}
      />
      <Tile
        href={languageHref(PORTAL_ROUTES.profile, lang)}
        label={t(lang, 'dashboard.tile.profile')}
        icon="user"
        done={profile.status === 'ok' && profile.value.firstMissing === null}
        content={profileContent(lang, data)}
      />
      <Tile
        href={languageHref(PORTAL_ROUTES.applications, lang)}
        label={t(lang, 'dashboard.tile.applications')}
        icon="file"
        content={applicationsContent(lang, data)}
      />
      <Tile
        href={languageHref(PORTAL_ROUTES.admit, lang)}
        label={t(lang, 'dashboard.tile.admit')}
        icon="card"
        content={{ text: t(lang, 'admitCards.empty') }}
      />
    </ul>
  );
}
