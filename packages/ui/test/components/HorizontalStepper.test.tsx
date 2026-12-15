// @vitest-environment jsdom
// R1-58 Task 8: the horizontal stepper of layout A (revamp §6.2 item 3, defect W5).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { LA } from '../../src/fixtures/sample.js';
import {
  HorizontalStepper,
  type StepperState,
  type StepperStep,
} from '../../src/layout/HorizontalStepper.js';
import type { Lang } from '../../src/text/i18n.js';
import { markup, textOf } from '../support/content-dom.js';

afterEach(cleanup);

/** The 5 steps of LA with the given states; `current` is the 1-based number of the current step. */
function steps(states: readonly StepperState[], current: number, lang: Lang = 'en'): StepperStep[] {
  return LA.steps.map((name, index) => ({
    name: name[lang],
    state: states[index] ?? 'notStarted',
    current: index + 1 === current,
    href: states[index] === 'completed' ? LA.stepHref.replace(/1$/, String(index + 1)) : undefined,
  }));
}

const DEFAULT: readonly StepperState[] = [
  'completed',
  'inProgress',
  'notStarted',
  'notStarted',
  'locked',
];

function items(host: Element): Element[] {
  return [...host.querySelectorAll('ol > li')];
}

describe('HorizontalStepper', () => {
  it('TC-R1-58-27 stepper states, links and aria-current', () => {
    const element = <HorizontalStepper lang="en" steps={steps(DEFAULT, 2)} />;
    const host = markup(element);
    const navs = host.querySelectorAll('nav');
    expect(navs).toHaveLength(1);
    expect(navs[0]?.getAttribute('aria-label')).toBe('Application steps');
    const lists = host.querySelectorAll('ol');
    expect(lists).toHaveLength(1);
    const li = items(host);
    expect(li).toHaveLength(5);
    const [one, two, three, four, five] = li;

    const link = one?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/applications/A1/steps/1');
    expect(link?.textContent).toContain('Personal details');
    expect(link?.textContent).toContain('Completed');
    expect(one?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(one?.querySelector('.rb-hstep-mark svg.rb-icon')).not.toBeNull();

    expect(two?.querySelector('a')).toBeNull();
    expect(two?.getAttribute('aria-current')).toBe('step');
    expect(textOf(two?.querySelector('.rb-hstep-state'))).toBe('In progress');
    expect(textOf(two?.querySelector('.rb-hstep-mark'))).toBe('2');

    for (const step of [three, four]) {
      expect(step?.querySelector('a')).toBeNull();
      expect(step?.hasAttribute('aria-current')).toBe(false);
      expect(textOf(step?.querySelector('.rb-hstep-state'))).toBe('Not started');
    }

    expect(five?.querySelector('a')).toBeNull();
    expect(textOf(five?.querySelector('.rb-hstep-state'))).toBe('Locked');
    expect(five?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(textOf(five?.querySelector('.rb-hstep-name'))).toBe('Preview and submit');

    expect(host.querySelectorAll('[aria-current]')).toHaveLength(1);
    expect(textOf(host.querySelector('.rb-hstepper-line > span'))).toBe('Step 2 of 5: Service');
    const button = host.querySelector('button');
    expect(textOf(button)).toBe('All steps');
    expect(button?.getAttribute('aria-controls')).toBe(lists[0]?.id);
    expect(lists[0]?.id).not.toBe('');
    expect(renderToStaticMarkup(element)).not.toContain(' style="');
  });

  it('TC-R1-58-28 stepper boundaries', () => {
    // (a) The first step is current.
    const first = markup(
      <HorizontalStepper
        lang="en"
        steps={steps(['inProgress', 'notStarted', 'notStarted', 'notStarted', 'locked'], 1)}
      />,
    );
    expect(first.querySelectorAll('a')).toHaveLength(0);
    expect(first.querySelector('li:first-child')?.getAttribute('aria-current')).toBe('step');
    expect(textOf(first.querySelector('.rb-hstepper-line > span'))).toBe(
      'Step 1 of 5: Personal details',
    );

    // (b) The last step is current.
    const last = markup(
      <HorizontalStepper
        lang="en"
        steps={steps(['completed', 'completed', 'completed', 'completed', 'inProgress'], 5)}
      />,
    );
    expect(last.querySelectorAll('a')).toHaveLength(4);
    const fifth = items(last)[4];
    expect(fifth?.getAttribute('aria-current')).toBe('step');
    expect(fifth?.querySelector('a')).toBeNull();

    // (c) The current step is completed (W5): the tick and Completed, not a link.
    const done = markup(
      <HorizontalStepper
        lang="en"
        steps={steps(['completed', 'completed', 'notStarted', 'notStarted', 'locked'], 2)}
      />,
    );
    const second = items(done)[1];
    expect(second?.querySelector('svg')).not.toBeNull();
    expect(textOf(second?.querySelector('.rb-hstep-state'))).toBe('Completed');
    expect(second?.getAttribute('aria-current')).toBe('step');
    expect(second?.querySelector('a')).toBeNull();
    expect(done.querySelectorAll('a')).toHaveLength(1);

    // (d) 2 current steps, or none.
    const two = steps(DEFAULT, 2).map((step, index) => ({ ...step, current: index < 2 }));
    expect(() => renderToStaticMarkup(<HorizontalStepper lang="en" steps={two} />)).toThrow(
      new Error('stepper: exactly one current step'),
    );
    expect(() =>
      renderToStaticMarkup(<HorizontalStepper lang="en" steps={steps(DEFAULT, 0)} />),
    ).toThrow(new Error('stepper: exactly one current step'));
  });

  it('TC-R1-59-60 (unit) (review) a completed step and a step in progress with an href are links', () => {
    // OQ1, owner answer of 2026-12-15 (PR #80): a step that is completed or in progress (and not
    // current) is a link; the current step, a step not started and a locked step are not links,
    // even with an href.
    const states: StepperState[] = [
      'completed',
      'inProgress',
      'inProgress',
      'notStarted',
      'locked',
    ];
    const all = LA.steps.map((name, index) => ({
      name: name.en,
      state: states[index] ?? 'notStarted',
      current: index === 2,
      href: `/step/${String(index + 1)}`,
    }));
    const host = markup(<HorizontalStepper lang="en" steps={all} />);
    expect(items(host).map((li) => li.querySelector('a')?.getAttribute('href') ?? null)).toEqual([
      '/step/1',
      '/step/2',
      null,
      null,
      null,
    ]);
    // A step in progress with no href is not a link.
    const noHref = all.map((step, index) => (index === 1 ? { ...step, href: undefined } : step));
    const second = items(markup(<HorizontalStepper lang="en" steps={noHref} />))[1];
    expect(second?.querySelector('a')).toBeNull();
  });

  it('TC-R1-58-30 (unit) the All steps button opens and closes the list', () => {
    const server = markup(<HorizontalStepper lang="en" steps={steps(DEFAULT, 2)} />);
    expect(server.querySelector('[data-open]')).toBeNull();
    expect(server.querySelector('button')?.hasAttribute('hidden')).toBe(true);

    const { container } = render(<HorizontalStepper lang="en" steps={steps(DEFAULT, 2)} />);
    const button = screen.getByRole('button', { name: 'All steps' });
    expect(button.hasAttribute('hidden')).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    const list = document.getElementById(button.getAttribute('aria-controls') ?? '');
    expect(list?.tagName).toBe('OL');
    expect(list?.getAttribute('data-open')).toBe('false');

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(list?.getAttribute('data-open')).toBe('true');

    // The focus is on the button (a real click focuses it); Escape acts only for its own focus.
    button.focus();
    act(() => {
      fireEvent.keyDown(button, { key: 'Escape' });
    });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(list?.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(button);
    expect(container.innerHTML).not.toContain(' style="');
  });

  it('TC-R1-58-30 (unit) the line in Bengali has Bengali digits and the Bengali step name', () => {
    const host = markup(<HorizontalStepper lang="bn" steps={steps(DEFAULT, 2, 'bn')} />);
    const line = textOf(host.querySelector('.rb-hstepper-line > span'));
    expect(line).toContain('২');
    expect(line).toContain('৫');
    expect(line).toContain('চাকরি');
    expect(line).not.toMatch(/[0-9]/);
    expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe('আবেদনের ধাপ');
    expect(textOf(host.querySelector('button'))).toBe('সব ধাপ');
    expect(textOf(items(host)[1]?.querySelector('.rb-hstep-mark'))).toBe('২');
  });
});
