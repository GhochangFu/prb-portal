// The 4 steps of an application. The number is decoration: the list has its own numbers.
import { formatNumber, type Lang, t } from '@prb/ui';
import type { ReactElement } from 'react';

const STEPS = [1, 2, 3, 4] as const;

export function HowToApply({ lang }: { lang: Lang }): ReactElement {
  return (
    <section className="rb-home-sec" aria-labelledby="home-steps">
      <h2 id="home-steps">{t(lang, 'home.steps.heading')}</h2>
      <ol className="rb-home-steps">
        {STEPS.map((step) => (
          <li className="rb-home-step" key={step}>
            <span className="rb-home-step-no" aria-hidden="true">
              {formatNumber(step, lang)}
            </span>
            <div>
              <h3>{t(lang, `home.steps.${step}.title`)}</h3>
              <p>{t(lang, `home.steps.${step}.body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
