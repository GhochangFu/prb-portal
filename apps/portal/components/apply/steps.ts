// The steps and the values of the layout-A frame of the application page (R1-59, revamp §6.2):
// the steps of the stepper from the draft (planner decisions P1, P2; lead decision Q1), the values
// of the application strip, and the links of the Help card. No 'use client': a server component
// and a client component import it.
import {
  DECLARATION_TEXTS,
  detailsSectionOf,
  type DeclarationTexts,
  type DraftView,
  type SectionState,
} from '@prb/application/form';
import { PROFILE_FIELDS, type DriveListItem } from '@prb/eligibility';
import {
  PORTAL_ROUTES,
  languageHref,
  t,
  type HelpLinks,
  type Lang,
  type StepperState,
  type StepperStep,
} from '@prb/ui';
import {
  EDIT_STEP,
  PREVIEW_STEP,
  SUBMITTED_STEP,
  UPLOADS_STEP,
  guideHref,
  sectionHref,
} from '../../lib/drive-paths';
import { formStepId, stepAnchor } from '../../lib/guide-step';
import { profileValueText } from './display';
import { uploadStepState } from './upload/declarations';

/** true when each section and the upload step are complete: the preview step opens (R1-16). */
export function previewOpenOf(view: DraftView): boolean {
  return (
    view.sections.every((section) => section.state === 'complete') &&
    stateOf(view, UPLOADS_STEP) === 'complete'
  );
}

/**
 * The current step. A submitted application: PREVIEW_STEP (P13). Else the query value when it is a
 * section ID or 'uploads', or 'preview' when the preview is open; else the first section that is
 * not complete; else 'uploads' when it is not complete; else PREVIEW_STEP.
 */
export function currentSectionOf(view: DraftView, sectionParam: string | undefined): string {
  if (view.state === 'submitted') return PREVIEW_STEP;
  const details = detailsSectionOf(view);
  // R1-153: the details of the documents show on the upload step.
  if (details !== null && sectionParam === details) return UPLOADS_STEP;
  const ids = formStepsOf(view).map((section) => section.id);
  if (sectionParam !== undefined && (ids.includes(sectionParam) || sectionParam === UPLOADS_STEP)) {
    return sectionParam;
  }
  const open = view.sections.find(
    (section) => section.id !== details && section.state !== 'complete',
  );
  if (open !== undefined) return open.id;
  return stateOf(view, UPLOADS_STEP) === 'complete' ? PREVIEW_STEP : UPLOADS_STEP;
}

/**
 * The state of a section of the view, or of the upload step (from the files and the 2 upload
 * declarations of the view at the versions of `texts`, R1-60 P19).
 */
export function stateOf(
  view: DraftView,
  sectionId: string,
  texts: DeclarationTexts = DECLARATION_TEXTS,
): SectionState {
  if (sectionId === UPLOADS_STEP) {
    const files = uploadStepState(view, texts);
    const details = view.sections.find((section) => section.id === detailsSectionOf(view))?.state;
    if (details === undefined || details === files) return files;
    // With no detail to give the section is complete: only the files count.
    return details === 'complete' ? files : 'incomplete';
  }
  return view.sections.find((section) => section.id === sectionId)?.state ?? 'not_started';
}

/** The sections of the form that are a step: not the section of the document details (R1-153). */
export function formStepsOf(view: DraftView): DraftView['form']['sections'] {
  const details = detailsSectionOf(view);
  return view.form.sections.filter((section) => section.id !== details);
}

/** The IDs of the steps that have a page: the sections of the form, then the upload step. */
function pageSteps(view: DraftView): string[] {
  return [...formStepsOf(view).map((section) => section.id), UPLOADS_STEP];
}

/**
 * The steps of the stepper: each section of the form, then the upload step, then "Preview and
 * submit". State (P2): `completed` for a complete step; else `inProgress` for the current step or
 * an `incomplete` step; else `notStarted`. A `completed` or `inProgress` step that is not current
 * has `href` = sectionHref(view.driveCode, id, lang) (OQ1, owner answer of 2026-12-15, PR #80).
 * The last step (R1-16): `locked` until each step is complete; `inProgress` and current on the
 * preview; else `notStarted` (no href). A submitted application: each step `completed`, no href,
 * the last step current.
 * A `current` that is not a step makes the first step the current step.
 */
export function stepperStepsOf(view: DraftView, current: string, lang: Lang): StepperStep[] {
  const previewName = t(lang, 'apply.step.preview');
  const ids = pageSteps(view);
  if (view.state === 'submitted') {
    return [
      ...ids.map((id): StepperStep => ({ name: stepName(view, id, lang), state: 'completed' })),
      { name: previewName, state: 'completed', current: true },
    ];
  }
  const open = previewOpenOf(view);
  const onPreview = open && current === PREVIEW_STEP;
  const currentId = onPreview ? undefined : ids.includes(current) ? current : ids[0];
  const steps = ids.map((id): StepperStep => {
    const state = stateOf(view, id);
    const isCurrent = id === currentId;
    const shown: StepperState =
      state === 'complete'
        ? 'completed'
        : isCurrent || state === 'incomplete'
          ? 'inProgress'
          : 'notStarted';
    return {
      name: stepName(view, id, lang),
      state: shown,
      current: isCurrent,
      href:
        shown !== 'notStarted' && !isCurrent ? sectionHref(view.driveCode, id, lang) : undefined,
    };
  });
  const last: StepperStep = !open
    ? { name: previewName, state: 'locked', current: false }
    : onPreview
      ? { name: previewName, state: 'inProgress', current: true }
      : { name: previewName, state: 'notStarted', current: false };
  return [...steps, last];
}

/** The name of a page step: the title of the section, or of the upload step. */
function stepName(view: DraftView, id: string, lang: Lang): string {
  return id === UPLOADS_STEP
    ? t(lang, 'upload.stepTitle')
    : (view.form.sections.find((section) => section.id === id)?.title[lang] ?? '');
}

/** The number of the step (from 1) and the number of steps (sections + 2). */
export function stepPositionOf(view: DraftView, current: string): { step: number; total: number } {
  const ids = pageSteps(view);
  const total = ids.length + 1;
  if (current === PREVIEW_STEP) return { step: total, total };
  return { step: Math.max(0, ids.indexOf(current)) + 1, total };
}

export interface StripValues {
  advtNo: string;
  category?: string | undefined;
  /** Paise. */
  feePaise?: number | undefined;
  lastDate: string;
}

/** The category is profileValueText of the field PROFILE_FIELDS.category (R1-93: EWS for a
 *  profile category EWS); '' gives no category. */
export function stripOfView(view: DraftView, lang: Lang): StripValues {
  const field = view.form.fields.find((item) => item.id === PROFILE_FIELDS.category);
  const category = field === undefined ? '' : profileValueText(field, view, lang);
  return {
    advtNo: view.advertisementNo,
    category: category === '' ? undefined : category,
    feePaise: view.fee === null ? undefined : view.fee.onlinePaise,
    lastDate: view.closesAt,
  };
}

/** The category is item.categoryLabel in the language; null gives no category (R1-67). */
export function stripOfItem(item: DriveListItem, lang: Lang): StripValues {
  return {
    advtNo: item.advertisementNo,
    category: item.categoryLabel === null ? undefined : item.categoryLabel[lang],
    feePaise: item.fee === null ? undefined : item.fee.onlinePaise,
    lastDate: item.closesAt,
  };
}

/** The steps of the guide for the upload step of the form: the first one that the guide has. */
const UPLOAD_GUIDE_STEPS = ['photo', 'signature', 'documents'];

/**
 * The step of the guide that agrees with a place of the application page (R1-150): a section ID,
 * UPLOADS_STEP, PREVIEW_STEP, SUBMITTED_STEP or EDIT_STEP. undefined: the guide has no such step.
 */
export function guideStepOf(guideSteps: readonly string[], place: string): string | undefined {
  if (place === EDIT_STEP) return undefined;
  const wanted =
    place === UPLOADS_STEP
      ? UPLOAD_GUIDE_STEPS
      : [place === PREVIEW_STEP || place === SUBMITTED_STEP ? place : formStepId(place)];
  return wanted.find((id) => guideSteps.includes(id));
}

/** The guide of the drive for the Help card: the IDs of its steps and the place of the candidate. */
export interface HelpGuide {
  driveCode: string;
  steps: readonly string[];
  place: string;
}

/**
 * information `/help#information`, howToApply PORTAL_ROUTES.how, faq, query, each through
 * languageHref. With a guide (R1-150), howToApply opens it at the step of the place, in a new tab:
 * the values of the form that are not saved stay.
 */
export function helpLinksOf(lang: Lang, guide?: HelpGuide): HelpLinks {
  if (guide !== undefined) {
    const step = guideStepOf(guide.steps, guide.place);
    const anchor = step === undefined ? '' : `#${stepAnchor(step)}`;
    return {
      ...helpLinksOf(lang),
      howToApply: `${guideHref(guide.driveCode, lang)}${anchor}`,
      howToApplyNewTab: true,
    };
  }
  return {
    information: languageHref('/help#information', lang),
    howToApply: languageHref(PORTAL_ROUTES.how, lang),
    faq: languageHref(PORTAL_ROUTES.faq, lang),
    query: languageHref(PORTAL_ROUTES.query, lang),
  };
}
