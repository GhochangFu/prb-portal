// The applications of the candidate on the dashboard (R1-97 Task B3): the name, the date and the
// state of each one, the newest change first. The other actions are on "My applications". On a phone
// the rows are blocks: the roles keep the table for a screen reader.
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { applicationKindOf } from '@prb/summary/next-action';
import { formatDateTime, type Lang, languageHref, PORTAL_ROUTES, t } from '@prb/ui';
import type { ReactElement } from 'react';
import { actionHref } from '../../lib/application-paths';
import { stateKeyOf, stateToneOf } from '../applications/state-text';
import { keepTogether } from '../home/texts';
import type { DashboardData } from './data';
import { DateMark, withParts } from './texts';

function ApplicationRow({ lang, item }: { lang: Lang; item: ApplicationListItem }): ReactElement {
  const name = keepTogether(item.names[lang]);
  const { nextAction, state, paymentState, changedAt } = item;
  return (
    <tr role="row">
      <td role="cell" className="rb-dash-app-name">
        {nextAction.kind === 'continue' ? (
          <a href={actionHref(nextAction.href, lang)}>{name}</a>
        ) : (
          name
        )}
      </td>
      <td role="cell">
        {withParts(t(lang, state === 'draft' ? 'applications.started' : 'applications.changed'), {
          date: <DateMark at={changedAt}>{formatDateTime(changedAt, lang)}</DateMark>,
        })}
      </td>
      <td role="cell">
        <span className={`rb-badge rb-badge-${stateToneOf(state, paymentState)}`}>
          {t(lang, stateKeyOf(state, paymentState))}
        </span>
        {/* The reason why the row has no payment link, as on "My applications". */}
        {applicationKindOf(state, paymentState) === 'feeDue' ? (
          <>
            {' '}
            <span className="rb-dash-app-note">{t(lang, 'submitted.payNote')}</span>
          </>
        ) : null}
      </td>
    </tr>
  );
}

const COLUMNS = [
  'dashboard.apps.advertisement',
  'dashboard.apps.date',
  'dashboard.apps.status',
] as const;

export function ApplicationList({
  lang,
  applications,
}: {
  lang: Lang;
  applications: DashboardData['applications'];
}): ReactElement {
  const items =
    applications.status === 'ok'
      ? [...applications.value].sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt))
      : [];
  return (
    <section className="rb-dash-sec" aria-labelledby="dash-apps">
      <div className="rb-dash-sec-head">
        <h2 id="dash-apps">{t(lang, 'dashboard.apps.heading')}</h2>
        <a href={languageHref(PORTAL_ROUTES.applications, lang)}>
          {t(lang, 'dashboard.apps.seeAll')}
          <span className="rb-sr">{`: ${t(lang, 'nav.applications')}`}</span>
        </a>
      </div>
      {items.length === 0 ? (
        <p className="rb-dash-empty">
          {t(
            lang,
            applications.status === 'ok'
              ? 'applications.empty.title'
              : 'dashboard.apps.unavailable',
          )}
        </p>
      ) : (
        <table className="rb-dash-apps" role="table" aria-labelledby="dash-apps">
          <thead role="rowgroup">
            <tr role="row">
              {COLUMNS.map((key) => (
                <th key={key} scope="col" role="columnheader">
                  {t(lang, key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {items.map((item) => (
              <ApplicationRow key={item.driveCode} lang={lang} item={item} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
