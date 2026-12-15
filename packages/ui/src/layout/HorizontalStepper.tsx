'use client';
// The horizontal stepper of layout A (R1-58, revamp §6.2 item 3). On a desktop: 1 bar with the
// steps; a completed step shows a tick; a completed step and a step in progress are links (OQ1,
// owner answer of 2026-12-15, PR #80); the current step has the primary-soft
// background and a 3 px primary line at the bottom. On a phone: 1 line "Step 2 of 5: Service" and
// an "All steps" button that opens the list. The current step can be completed (defect W5): it
// keeps the tick and the text Completed, and it is not a link. The button works as the header menu:
// before hydration it is hidden and the list has no `data-open` (the CSS shows it); Escape from the
// list or the button closes the list and puts the focus on the button.
import { type ReactElement, useEffect, useId, useRef, useState } from 'react';
import { useHydrated } from '../shell/useHydrated.js';
import { Icon } from '../primitives/Icon.js';
import { formatNumber } from '../text/format.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';

export type StepperState = 'completed' | 'inProgress' | 'notStarted' | 'locked';

export interface StepperStep {
  name: string;
  state: StepperState;
  /** Exactly 1 step is the current step. */
  current?: boolean | undefined;
  /**
   * Used only for a step that is completed or in progress and is not the current step; a step not
   * started and a locked step are never links.
   */
  href?: string | undefined;
}

export interface HorizontalStepperProps {
  lang: Lang;
  steps: readonly StepperStep[];
}

const STATE_TEXT: Readonly<Record<StepperState, MessageKey>> = {
  completed: 'frame.completed',
  inProgress: 'frame.inProgress',
  notStarted: 'frame.notStarted',
  locked: 'stepper.locked',
};

function Mark({ state, n, lang }: { state: StepperState; n: number; lang: Lang }): ReactElement {
  return (
    <span className="rb-hstep-mark" aria-hidden="true">
      {state === 'completed' ? (
        <Icon name="check" />
      ) : state === 'locked' ? (
        <Icon name="lock" />
      ) : (
        formatNumber(n, lang)
      )}
    </span>
  );
}

/** Throws Error('stepper: exactly one current step') when 0 or 2 or more steps are current. */
export function HorizontalStepper({ lang, steps }: HorizontalStepperProps): ReactElement {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Only an Escape from the list or its button (another part of the page can use Escape).
      const focus = document.activeElement;
      const list = document.getElementById(listId);
      if (focus === null || !(list?.contains(focus) === true || buttonRef.current === focus)) {
        return;
      }
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, listId]);

  const currentIndex = steps.findIndex((step) => step.current === true);
  if (currentIndex < 0 || steps.filter((step) => step.current === true).length !== 1) {
    throw new Error('stepper: exactly one current step');
  }
  const currentStep = steps[currentIndex] as StepperStep;

  return (
    <nav className="rb-hstepper rb-compact" aria-label={t(lang, 'frame.stepsLabel')}>
      <p className="rb-hstepper-line">
        <span>
          {t(lang, 'frame.progress', {
            n: formatNumber(currentIndex + 1, lang),
            total: formatNumber(steps.length, lang),
            step: currentStep.name,
          })}
        </span>
        <button
          ref={buttonRef}
          type="button"
          className="rb-btn rb-btn-secondary rb-btn-sm rb-hstepper-toggle"
          aria-expanded={open}
          aria-controls={listId}
          hidden={!hydrated}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {t(lang, 'stepper.allSteps')}
        </button>
      </p>
      <ol className="rb-hstepper-list" id={listId} data-open={hydrated ? open : undefined}>
        {steps.map((step, index) => {
          const isCurrent = index === currentIndex;
          const content = (
            <>
              <Mark state={step.state} n={index + 1} lang={lang} />
              <span className="rb-hstep-text">
                <span className="rb-hstep-name">{step.name}</span>
                <span className="rb-hstep-state">{t(lang, STATE_TEXT[step.state])}</span>
              </span>
            </>
          );
          const link =
            (step.state === 'completed' || step.state === 'inProgress') &&
            !isCurrent &&
            step.href !== undefined;
          return (
            <li
              key={`${String(index)}-${step.name}`}
              data-state={step.state}
              aria-current={isCurrent ? 'step' : undefined}
            >
              {link ? (
                <a className="rb-hstep" href={step.href}>
                  {content}
                </a>
              ) : (
                <span className="rb-hstep">{content}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
