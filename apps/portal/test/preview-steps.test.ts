// @vitest-environment jsdom
// The preview step in the stepper (R1-16 Task 7): step 5 unlocks only when each section and the
// upload step are complete; the current step of the page; the steps of a submitted application.
import type { DraftView } from '@prb/application/form';
import { HorizontalStepper } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { sectionHref } from '../lib/drive-paths.js';
import { draftView, declaredBoth } from './apply-fixtures.js';

const { currentSectionOf, previewOpenOf, stepperStepsOf, stepPositionOf } =
  await import('../components/apply/steps.js');

const CODE = 'wbp_cons_2024';

afterEach(() => {
  cleanup();
});

type State = 'complete' | 'incomplete' | 'not_started';

function withSections(view: DraftView, states: Record<string, State>): DraftView {
  return {
    ...view,
    sections: view.sections.map((section) => ({
      id: section.id,
      state: states[section.id] ?? 'complete',
    })),
  };
}

/** (a): 3 sections complete, the photo and the signature checked. */
function viewA(): DraftView {
  const view = withSections(draftView(CODE), {});
  return {
    ...view,
    files: view.files.map((file) => ({
      ...file,
      state: 'checked' as const,
      sizeBytes: 20000,
      contentType: 'image/jpeg',
      checkedAt: '2024-03-10T06:00:00.000Z',
    })),
    declarations: declaredBoth(),
  };
}

function withFile(view: DraftView, slot: string, state: 'missing' | 'checked'): DraftView {
  return {
    ...view,
    files: view.files.map((file) => (file.slot === slot ? { ...file, state } : file)),
  };
}

function submittedOf(view: DraftView): DraftView {
  return {
    ...view,
    state: 'submitted',
    applicationNo: 'WC24000001',
    submittedAt: '2024-03-10T06:30:00.000Z',
    place: 'Kolkata',
  };
}

describe('the preview step in the stepper', () => {
  it('TC-R1-16-09 step 5 unlocks only when all steps are complete', () => {
    const a = viewA();
    const b = withSections(a, { service: 'incomplete' });
    const c = withFile(a, 'signature', 'missing');
    const d: DraftView = {
      ...withSections(draftView(CODE), {}),
      files: [],
      declarations: declaredBoth(),
    };
    const f = submittedOf(a);

    // (a)
    let steps = stepperStepsOf(a, 'uploads', 'en');
    expect(steps).toHaveLength(5);
    expect(steps[4]).toEqual({ name: 'Preview and submit', state: 'notStarted', current: false });
    expect(steps[4]?.href).toBeUndefined();
    expect(previewOpenOf(a)).toBe(true);
    // (b) and (c)
    for (const view of [b, c]) {
      steps = stepperStepsOf(view, 'uploads', 'en');
      expect(steps[4]?.state).toBe('locked');
      expect(steps[4]?.current).toBe(false);
      expect(steps[4]?.href).toBeUndefined();
      expect(previewOpenOf(view)).toBe(false);
    }
    // (d)
    steps = stepperStepsOf(d, 'education', 'en');
    expect(steps[4]?.state).toBe('notStarted');
    expect(previewOpenOf(d)).toBe(true);
    // (e)
    steps = stepperStepsOf(a, 'preview', 'en');
    expect(steps[4]).toMatchObject({ state: 'inProgress', current: true });
    expect(steps[4]?.href).toBeUndefined();
    ['personal', 'service', 'education', 'uploads'].forEach((id, index) => {
      expect(steps[index]).toMatchObject({
        state: 'completed',
        current: false,
        href: sectionHref(CODE, id, 'en'),
      });
    });
    // (f)
    steps = stepperStepsOf(f, 'preview', 'en');
    expect(steps.map((step) => step.state)).toEqual([
      'completed',
      'completed',
      'completed',
      'completed',
      'completed',
    ]);
    expect(steps.filter((step) => step.href !== undefined)).toEqual([]);
    expect(steps.map((step) => step.current === true)).toEqual([false, false, false, false, true]);
    // A section of a submitted application gives the same steps.
    expect(stepperStepsOf(f, 'service', 'en')).toEqual(steps);

    // The current step of the page.
    expect(currentSectionOf(a, 'preview')).toBe('preview');
    expect(currentSectionOf(b, 'preview')).toBe('service');
    expect(currentSectionOf(c, 'preview')).toBe('uploads');
    expect(currentSectionOf(a, undefined)).toBe('preview');
    expect(currentSectionOf(c, undefined)).toBe('uploads');
    expect(currentSectionOf(a, 'submitted')).toBe('preview');
    expect(currentSectionOf(f, 'service')).toBe('preview');
    expect(currentSectionOf(f, undefined)).toBe('preview');
    // A section ID and the upload step stay as today.
    expect(currentSectionOf(a, 'service')).toBe('service');
    expect(currentSectionOf(c, 'uploads')).toBe('uploads');

    expect(stepPositionOf(a, 'preview')).toEqual({ step: 5, total: 5 });
    expect(stepPositionOf(a, 'uploads')).toEqual({ step: 4, total: 5 });

    // The stepper renders the steps of (a), (e) and (f) with no error.
    for (const [view, current] of [
      [a, 'uploads'],
      [a, 'preview'],
      [f, 'preview'],
    ] as const) {
      const page = render(
        createElement(HorizontalStepper, {
          lang: 'en',
          steps: stepperStepsOf(view, current, 'en'),
        }),
      );
      expect(page.container.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
      cleanup();
    }
  });
});
