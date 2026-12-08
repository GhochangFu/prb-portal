// One section of the preview: the answers as a dl, with a Change link back to the step. A locked
// application (after submission, owner decision 3) has no Change link.
import type { ReactElement, ReactNode } from 'react';
import { t, type Lang } from '../text/i18n.js';

export interface ReviewListProps {
  title: string;
  rows: readonly { label: string; value: ReactNode }[];
  changeHref?: string;
  locked?: boolean;
  lang?: Lang;
}

/** The section name inside "Change {section}": lower case first letter in English. */
function sectionName(title: string, lang: Lang): string {
  if (lang === 'bn') return title;
  return title.charAt(0).toLowerCase() + title.slice(1);
}

export function ReviewList({
  title,
  rows,
  changeHref,
  locked = false,
  lang = 'en',
}: ReviewListProps): ReactElement {
  return (
    <section className="rb-review">
      <div className="rb-review-head">
        <h2>{title}</h2>
        {changeHref === undefined || locked ? null : (
          <a
            className="rb-btn rb-btn-tertiary rb-btn-sm"
            href={changeHref}
            aria-label={t(lang, 'review.changeSection', { section: sectionName(title, lang) })}
          >
            {t(lang, 'review.change')}
          </a>
        )}
      </div>
      <dl>
        {rows.map((row) => (
          <div key={row.label} className="rb-review-row">
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
