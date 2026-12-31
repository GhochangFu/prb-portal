// @vitest-environment jsdom
// R1-58 Task 10: the step card of layout A (revamp §6.2 item 4).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StepCard } from '../../src/layout/StepCard.js';
import { t } from '../../src/text/i18n.js';
import { markup, textOf } from '../support/content-dom.js';

afterEach(cleanup);

const SAVED = '2026-12-12T09:24:00Z';

describe('StepCard', () => {
  it('TC-R1-160-11 (unit) no foot: the host has its own submit button', () => {
    const host = markup(
      <StepCard lang="en" id="sc" title="Preview" step={5} total={5} foot={false}>
        <p>body</p>
      </StepCard>,
    );
    expect(host.querySelector('.rb-stepcard-foot')).toBeNull();
    expect(host.querySelector('button')).toBeNull();
    expect(textOf(host.querySelector('.rb-stepcard-body'))).toBe('body');
  });

  it('TC-R1-58-38 step card head, body and foot', () => {
    // (a) With onSaveDraft and draftSavedAt.
    const spy = vi.fn();
    const card = (
      <StepCard
        lang="en"
        id="sc"
        title="Service"
        step={2}
        total={5}
        draftSavedAt={SAVED}
        onSaveDraft={spy}
      >
        <p>body</p>
      </StepCard>
    );
    const host = markup(card);
    const section = host.querySelector('section.rb-stepcard');
    expect(section?.className).toBe('rb-stepcard rb-compact');
    expect(section?.getAttribute('aria-labelledby')).toBe('sc-title');
    const headings = host.querySelectorAll('h2');
    expect(headings).toHaveLength(1);
    expect(textOf(headings[0])).toBe('Service');
    expect(headings[0]?.id).toBe('sc-title');
    expect(textOf(host.querySelector('.rb-stepcard-step'))).toBe('Step 2 of 5');
    const status = host.querySelectorAll('[role="status"]');
    expect(status).toHaveLength(1);
    expect(textOf(status[0])).toBe('Draft saved at 2:54 pm');
    expect(textOf(host.querySelector('.rb-stepcard-body'))).toBe('body');
    const foot = host.querySelector('.rb-stepcard-foot');
    const primary = foot?.querySelector('button.rb-btn-primary[type="submit"]');
    expect(textOf(primary)).toBe('Save and continue');
    const secondary = foot?.querySelector('button.rb-btn-secondary[type="button"]');
    expect(textOf(secondary)).toBe('Save draft');
    expect(host.querySelectorAll('.rb-btn-primary')).toHaveLength(1);
    expect(textOf(foot)).toContain('Fields marked * are required');

    render(card);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(spy).toHaveBeenCalledTimes(1);

    // (b) No onSaveDraft and no draftSavedAt.
    const plain = markup(
      <StepCard lang="en" id="sc" title="Service" step={2} total={5}>
        <p>body</p>
      </StepCard>,
    );
    expect(textOf(plain)).not.toContain('Save draft');
    expect(textOf(plain)).not.toContain('Draft saved');
    const empty = plain.querySelectorAll('[role="status"]');
    expect(empty).toHaveLength(1);
    expect(empty[0]?.textContent).toBe('');

    // (c) Bengali.
    const bn = markup(
      <StepCard
        lang="bn"
        id="sc"
        title="চাকরি"
        step={2}
        total={5}
        draftSavedAt={SAVED}
        onSaveDraft={() => undefined}
      >
        <p>body</p>
      </StepCard>,
    );
    expect(textOf(bn.querySelector('h2'))).toBe('চাকরি');
    expect(textOf(bn.querySelector('.rb-stepcard-step'))).toBe(
      t('bn', 'frame.stepOf', { n: '২', total: '৫' }),
    );
    expect(textOf(bn.querySelector('[role="status"]'))).toBe(
      t('bn', 'apply.savedAt', { time: 'দুপুর ২:৫৪' }),
    );
    expect(bn.querySelector('.rb-stepcard-head')?.textContent).not.toMatch(/[0-9]/);
    expect(textOf(bn.querySelector('.rb-btn-primary'))).toBe(t('bn', 'apply.saveContinue'));
    expect(textOf(bn.querySelector('.rb-btn-secondary'))).toBe(t('bn', 'apply.saveDraft'));

    // A step that is not in 1 to total.
    for (const [step, total] of [
      [6, 5],
      [0, 5],
      [1.5, 5],
      [1, 0],
    ] as const) {
      expect(
        () =>
          markup(
            <StepCard lang="en" id="sc" title="Service" step={step} total={total}>
              <p>body</p>
            </StepCard>,
          ),
        `${String(step)} of ${String(total)}`,
      ).toThrow(RangeError);
    }
  });
});
