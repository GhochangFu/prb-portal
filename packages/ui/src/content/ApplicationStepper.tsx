// The steps of a short flow (for example sign-up): done steps link back, the current step has
// aria-current, later steps are not links. Under 560 px the compact line shows (ApplicationStepper
// README).
import type { ReactElement } from 'react';
import { Icon } from '../primitives/Icon.js';
import { formatNumber } from '../text/format.js';
import { t, type Lang } from '../text/i18n.js';

export interface ApplicationStepperProps {
  /** The accessible name of the list, for example "Registration steps". */
  label: string;
  steps: readonly string[];
  /** The step on the screen, from 1. */
  current: number;
  /** The link of each step. Only a done step is a link. */
  hrefs?: readonly string[];
  lang?: Lang;
}

type StepState = 'done' | 'current' | 'upcoming';

function stateOf(n: number, current: number): StepState {
  if (n < current) return 'done';
  return n === current ? 'current' : 'upcoming';
}

export function ApplicationStepper({
  label,
  steps,
  current,
  hrefs,
  lang = 'en',
}: ApplicationStepperProps): ReactElement {
  const total = steps.length;
  return (
    <>
      <ol className="rb-stepper" aria-label={label}>
        {steps.map((name, i) => {
          const n = i + 1;
          const state = stateOf(n, current);
          const done = state === 'done';
          const content = (
            <>
              <span className="rb-step-mark">
                {done ? <Icon name="check" /> : formatNumber(n, lang)}
              </span>
              <span className="rb-step-label">
                {done ? <span className="rb-sr">{`${t(lang, 'stepper.completed')} `}</span> : null}
                {name}
              </span>
            </>
          );
          const href = done ? hrefs?.[i] : undefined;
          return (
            <li
              key={name}
              className="rb-step"
              data-state={state}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              {href === undefined ? content : <a href={href}>{content}</a>}
            </li>
          );
        })}
      </ol>
      <p className="rb-stepper-compact">
        <strong>{steps[current - 1]}</strong>
        {t(lang, 'frame.stepOf', {
          n: formatNumber(current, lang),
          total: formatNumber(total, lang),
        })}
      </p>
    </>
  );
}
