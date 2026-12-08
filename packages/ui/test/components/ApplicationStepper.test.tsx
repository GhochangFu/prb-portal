// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ApplicationStepper } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

describe('ApplicationStepper', () => {
  const stepper = (
    <ApplicationStepper
      label="Registration steps"
      steps={['Your details', 'Email ID', 'Password']}
      current={2}
      hrefs={['/sign-up/1', '/sign-up/2', '/sign-up/3']}
    />
  );

  it('TC-R1-38-55 done steps are links with a hidden Completed prefix, the current step has aria-current', () => {
    const host = markup(stepper);
    const list = host.querySelector('ol.rb-stepper');
    expect(list?.getAttribute('aria-label')).toBe('Registration steps');
    const items = [...(list?.querySelectorAll(':scope > li') ?? [])];
    expect(items).toHaveLength(3);
    const [one, two, three] = items;

    expect(one?.getAttribute('data-state')).toBe('done');
    const link = one?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/sign-up/1');
    expect(link?.querySelector('.rb-sr')?.outerHTML).toBe('<span class="rb-sr">Completed: </span>');
    expect(link?.querySelector('.rb-step-label')?.textContent).toBe('Completed: Your details');

    expect(two?.getAttribute('aria-current')).toBe('step');
    expect(two?.getAttribute('data-state')).toBe('current');
    expect(two?.querySelector('a')).toBeNull();
    expect(textOf(two?.querySelector('.rb-step-label'))).toBe('Email ID');

    expect(three?.getAttribute('data-state')).toBe('upcoming');
    expect(three?.querySelector('a')).toBeNull();
    expect(three?.hasAttribute('aria-current')).toBe(false);

    const compact = host.querySelector('p.rb-stepper-compact');
    expect(textOf(compact?.querySelector('strong'))).toBe('Email ID');
    expect(textOf(compact)).toBe('Email IDStep 2 of 3');
  });

  it('TC-R1-38-55 (more) markers: a tick for a done step, the number for the others', () => {
    const host = markup(stepper);
    const marks = [...host.querySelectorAll('.rb-step-mark')];
    expect(marks).toHaveLength(3);
    expect(marks[0]?.querySelector('svg.rb-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(textOf(marks[1])).toBe('2');
    expect(textOf(marks[2])).toBe('3');
  });

  it('TC-R1-38-55 (more) a done step without an href is not a link; Bengali texts', () => {
    const host = markup(
      <ApplicationStepper label="আবেদনের ধাপ" steps={['এক', 'দুই', 'তিন']} current={3} lang="bn" />,
    );
    expect(host.querySelector('a')).toBeNull();
    const done = host.querySelectorAll('[data-state="done"]');
    expect(done).toHaveLength(2);
    expect(done[0]?.querySelector('.rb-sr')?.textContent).toBe('সম্পূর্ণ: ');
    expect(textOf(host.querySelector('[aria-current="step"] .rb-step-mark'))).toBe('৩');
    expect(textOf(host.querySelector('.rb-stepper-compact'))).toBe('তিন৩টি ধাপের মধ্যে ধাপ ৩');
  });

  it('TC-R1-38-55 (fixture) the application-stepper fixture', () => {
    const host = markup(contentFixtures['application-stepper']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('ol.rb-stepper[aria-label]')).not.toBeNull();
    expect(host.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
  });
});
