// The result of the eligibility check: for each rule, a word with an icon and the candidate's own
// value (owner answer 16). Words with an icon, not status badges (finish review).
import type { ReactElement } from 'react';
import { Icon } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';

export interface EligibilityRow {
  /** A stable ID of the rule (for example its rule ID), used as the React key; else the index. */
  id?: string;
  rule: string;
  /** `unknown`: the profile cannot decide the rule; the application form checks it. */
  result: 'meets' | 'fails' | 'unknown';
  /** The candidate's own value: "You are 23 years 4 months 18 days". */
  value: string;
}

/** No rows: nothing renders. */
export function EligibilityList({
  lang = 'en',
  rows,
}: {
  lang?: Lang;
  rows: readonly EligibilityRow[];
}): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <dl className="rb-checks">
      {rows.map((row, index) => (
        <div key={row.id ?? `row-${String(index)}`}>
          <dt>{row.rule}</dt>
          <dd>
            {row.result === 'meets' ? (
              <span className="rb-rule-ok">
                <Icon name="check" />
                {t(lang, 'eligible.meets')}
              </span>
            ) : row.result === 'fails' ? (
              <span className="rb-rule-no">
                <Icon name="alert" />
                {t(lang, 'eligible.fails')}
              </span>
            ) : (
              <span className="rb-rule-unknown">
                <Icon name="info" />
                {t(lang, 'eligible.unknown')}
              </span>
            )}
            <span className="rb-small rb-muted">{row.value}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
