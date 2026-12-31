// The rules of 1 recruitment in clear words (R1-160), from the guide of the drive: on the page "How to
// apply" and on the page of the advertisement.
import { type Lang, t } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ViewRules } from '../../lib/guide-view';
import { GuideText } from './GuideText';

export function RecruitmentRules({
  lang,
  rules,
  moreRules = false,
}: {
  lang: Lang;
  rules: ViewRules;
  /** The page of the advertisement cannot show each rule. */
  moreRules?: boolean;
}): ReactElement {
  return (
    <section className="rb-la-card" aria-labelledby="recruitment-rules">
      <h2 id="recruitment-rules">{t(lang, 'guide.rules')}</h2>
      <div className="rb-rule-groups">
        {rules.map(({ title, items }, index) => (
          <div key={index}>
            <h3>
              <GuideText value={title} />
            </h3>
            <ul className="rb-ad-rules">
              {items.map((item, line) => (
                <li key={line}>
                  <GuideText value={item} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {moreRules ? <p className="rb-ad-note">{t(lang, 'advert.moreRules')}</p> : null}
    </section>
  );
}
