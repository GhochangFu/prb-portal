// The important dates of the dashboard (R1-97 Task B3), from the public drives at the service clock:
// the last date of each open drive that the candidate can still finish, or of an open drive with a fee
// that is not paid (the last date is the date to apply and to pay, `drives.lastDate`), the edit
// window of a complete application or of a draft that can still be submitted, and the opening date of
// a drive that opens soon. There is no date for an admit card or for an examination, because no data
// has one.
import type { PublicDrive } from '@prb/eligibility';
import { applicationKindOf, type ApplicationKind } from '@prb/summary/next-action';
import { formatDate, formatDateTime, type Lang, type MessageKey, t } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { keepTogether } from '../home/texts';
import type { DashboardData } from './data';
import { openDrivesOf } from './drives';
import { DateMark, withParts } from './texts';

interface DateRow {
  id: string;
  at: number;
  date: ReactNode;
  text: string;
}

function rowsOf(lang: Lang, data: DashboardData): DateRow[] {
  if (data.clock.status === 'failed') return [];
  const { drives } = data.clock.value;
  const applications = data.applications.status === 'ok' ? data.applications.value : [];
  const codesOf = (kind: ApplicationKind): Set<string> =>
    new Set(
      applications
        .filter((item) => applicationKindOf(item.state, item.paymentState) === kind)
        .map((item) => item.driveCode),
    );
  const complete = codesOf('complete');
  const drafts = codesOf('draft');
  const feeDue = codesOf('feeDue');
  const lastDateOf = (drive: PublicDrive, key: MessageKey): DateRow => ({
    id: `last-${drive.driveCode}`,
    at: Date.parse(drive.closesAtInstant),
    date: <DateMark at={drive.closesAtInstant}>{formatDateTime(drive.closesAt, lang)}</DateMark>,
    text: t(lang, key, { name: drive.names[lang] }),
  });
  const last = [
    ...openDrivesOf(data).map((drive) => lastDateOf(drive, 'dashboard.dates.lastDate')),
    ...drives
      .filter((drive) => drive.window === 'open' && feeDue.has(drive.driveCode))
      .map((drive) => lastDateOf(drive, 'dashboard.dates.lastDateFee')),
  ];
  const edits = drives.flatMap((drive) => {
    const window = drive.editWindow;
    // Only a submitted application can be edited: a draft counts while it can still be submitted.
    const canEdit =
      complete.has(drive.driveCode) || (drafts.has(drive.driveCode) && drive.window === 'open');
    if (window === null || !canEdit) return [];
    return [
      {
        id: `edit-${drive.driveCode}`,
        at: Date.parse(window.opensAtInstant),
        date: withParts(t(lang, 'home.edit.range'), {
          from: <DateMark at={window.opensAtInstant}>{formatDate(window.opensAt, lang)}</DateMark>,
          to: <DateMark at={window.closesAtInstant}>{formatDate(window.closesAt, lang)}</DateMark>,
        }),
        text: t(lang, 'dashboard.dates.editWindow', { name: drive.names[lang] }),
      },
    ];
  });
  const opening = drives
    .filter((drive) => drive.window === 'upcoming')
    .map((drive) => ({
      id: `open-${drive.driveCode}`,
      at: Date.parse(drive.opensAtInstant),
      date: <DateMark at={drive.opensAtInstant}>{formatDateTime(drive.opensAt, lang)}</DateMark>,
      text: `${t(lang, 'home.soon.heading')}: ${drive.names[lang]}`,
    }));
  return [...last, ...edits, ...opening].sort((a, b) => a.at - b.at);
}

export function Dates({ lang, data }: { lang: Lang; data: DashboardData }): ReactElement {
  const rows = rowsOf(lang, data);
  return (
    <section className="rb-dash-sec" aria-labelledby="dash-dates">
      <div className="rb-dash-sec-head">
        <h2 id="dash-dates">{t(lang, 'dashboard.dates.heading')}</h2>
      </div>
      {rows.length === 0 ? (
        <p className="rb-dash-empty">
          {t(
            lang,
            data.clock.status === 'ok' ? 'dashboard.dates.none' : 'dashboard.dates.unavailable',
          )}
        </p>
      ) : (
        <dl className="rb-dash-dates">
          {rows.map((row) => (
            <div key={row.id}>
              <dt>{row.date}</dt>
              <dd>{keepTogether(row.text)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
