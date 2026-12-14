// The gallery fixtures of the layout-A components (R1-58). Each one needs the portal scope
// (`portal: true`): the gallery root is `rb-root rb-portal`.
// horizontal-stepper: the parameter `current` is `1`, `2` (default) or `5` (TC-R1-58-28 (a),
// TC-R1-58-27, TC-R1-58-28 (b)); other values give the default.
import { ApplicationStrip } from '../layout/ApplicationStrip.js';
import { HorizontalStepper, type StepperState } from '../layout/HorizontalStepper.js';
import type { Lang } from '../text/i18n.js';
import type { FixtureMap } from './types.js';
import { LA } from './sample.js';

/** The states of the 5 steps and the number of the current step, for each value of `current`. */
const STEPPER: Readonly<
  Record<'1' | '2' | '5', { states: readonly StepperState[]; current: number }>
> = {
  '1': { states: ['inProgress', 'notStarted', 'notStarted', 'notStarted', 'locked'], current: 1 },
  '2': { states: ['completed', 'inProgress', 'notStarted', 'notStarted', 'locked'], current: 2 },
  '5': { states: ['completed', 'completed', 'completed', 'completed', 'inProgress'], current: 5 },
};

function stepperSteps(lang: Lang, param: string | undefined) {
  const { states, current } = param === '1' || param === '5' ? STEPPER[param] : STEPPER['2'];
  return LA.steps.map((name, index) => {
    const state = states[index] ?? 'notStarted';
    return {
      name: name[lang],
      state,
      current: index + 1 === current,
      href: state === 'completed' ? `/applications/A1/steps/${String(index + 1)}` : undefined,
    };
  });
}

export const layoutFixtures: FixtureMap = {
  'application-strip': {
    portal: true,
    render: ({ lang }) => (
      <ApplicationStrip
        lang={lang}
        advtNo={LA.strip.advtNo}
        category={LA.strip.category[lang]}
        fee={LA.strip.fee}
        lastDate={LA.strip.lastDate}
      />
    ),
  },
  'horizontal-stepper': {
    portal: true,
    render: ({ lang, params }) => (
      <HorizontalStepper lang={lang} steps={stepperSteps(lang, params.current)} />
    ),
  },
};
