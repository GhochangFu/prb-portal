// The step of the guide "How to apply" that agrees with a place of the application form (R1-150).
import { describe, expect, it } from 'vitest';
import { guideStepOf } from '../components/apply/steps.js';
import { EDIT_STEP, PREVIEW_STEP, SUBMITTED_STEP, UPLOADS_STEP } from '../lib/drive-paths.js';
import { formStepId } from '../lib/guide-step.js';

const STEPS = [
  'sign-up',
  'form-personal',
  'form-personal-2',
  'form-class-x',
  'photo',
  'signature',
  'documents',
  'preview',
  'submitted',
  'pdf',
];

describe('the step of the guide', () => {
  it('TC-R1-150-04 a section of the form gives the step that the guide script makes', () => {
    // The portal and guide/walk.ts use the same function.
    expect(formStepId('personal')).toBe('form-personal');
    expect(formStepId('class_x')).toBe('form-class-x');
    expect(formStepId('Class_X.')).toBe('form-class-x');
    expect(guideStepOf(STEPS, 'personal')).toBe('form-personal');
    expect(guideStepOf(STEPS, 'class_x')).toBe('form-class-x');
  });

  it('TC-R1-150-04 the uploads, the preview and a submitted application', () => {
    expect(guideStepOf(STEPS, UPLOADS_STEP)).toBe('photo');
    expect(guideStepOf(['documents', 'signature'], UPLOADS_STEP)).toBe('signature');
    expect(guideStepOf(['documents'], UPLOADS_STEP)).toBe('documents');
    expect(guideStepOf(STEPS, PREVIEW_STEP)).toBe('preview');
    expect(guideStepOf(STEPS, SUBMITTED_STEP)).toBe('submitted');
  });

  it('TC-R1-150-04 no step agrees: no step', () => {
    expect(guideStepOf(STEPS, 'service')).toBeUndefined();
    expect(guideStepOf(STEPS, EDIT_STEP)).toBeUndefined();
    expect(guideStepOf([], PREVIEW_STEP)).toBeUndefined();
    expect(guideStepOf(['sign-up'], UPLOADS_STEP)).toBeUndefined();
    // The ID of another step of the guide is not a section of the form.
    expect(guideStepOf(STEPS, 'sign-up')).toBeUndefined();
    expect(guideStepOf(STEPS, 'pdf')).toBeUndefined();
  });
});
