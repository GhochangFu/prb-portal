// The 4 steps of an application. The number is decoration: the list has its own numbers. Step 4 names
// the fee when an open drive has one (owner answer of 2026-12-23).
import type { PublicDrive } from '@prb/eligibility';
import { formatNumber, type Lang, t } from '@prb/ui';
import type { ReactElement } from 'react';
import { lastStepKeyOf } from './view';

const STEPS = [1, 2, 3, 4] as const;

export function HowToApply({
  lang,
  open,
}: {
  lang: Lang;
  open: readonly PublicDrive[];
}): ReactElement {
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
              <p>{t(lang, step === 4 ? lastStepKeyOf(open) : `home.steps.${step}.body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
