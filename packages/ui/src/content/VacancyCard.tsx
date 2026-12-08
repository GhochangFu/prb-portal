// One open advertisement: the title, the meta line under it, the facts and the deadline strip with
// "n days left" in the last 72 hours (VacancyCard README, proposal of TC-R1-38-59).
import type { ReactElement, ReactNode } from 'react';
import { Icon } from '../primitives/Icon.js';
import { daysLeft, formatDateTime, formatNumber } from '../text/format.js';
import { t, type Lang } from '../text/i18n.js';

export interface VacancyCardProps {
  lang?: Lang;
  title: string;
  /** The advertisement number and the publication date. */
  meta: string;
  facts: readonly { label: string; value: string }[];
  lastDate: Date;
  /** The clock of the server. */
  now: Date;
  /** The links of the card foot ("Read advertisement (PDF)", "Apply now"). */
  actions?: ReactNode;
}

export function VacancyCard({
  lang = 'en',
  title,
  meta,
  facts,
  lastDate,
  now,
  actions,
}: VacancyCardProps): ReactElement {
  const left = daysLeft(now, lastDate);
  return (
    <article className="rb-card">
      <div className="rb-card-body">
        <h3>{title}</h3>
        <p className="rb-card-meta">{meta}</p>
        <dl className="rb-facts">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="rb-deadline">
        <Icon name="clock" />
        <span>{t(lang, 'frame.lastDate', { date: formatDateTime(lastDate, lang) })}</span>
        {left === null ? null : (
          <strong>
            {left === 1
              ? t(lang, 'card.dayLeft')
              : t(lang, 'card.daysLeft', { n: formatNumber(left, lang) })}
          </strong>
        )}
      </p>
      {actions === undefined ? null : <div className="rb-card-foot">{actions}</div>}
    </article>
  );
}
