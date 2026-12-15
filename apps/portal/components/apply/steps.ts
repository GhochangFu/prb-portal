// The steps and the values of the layout-A frame of the application page (R1-59, revamp §6.2):
// the steps of the stepper from the draft (planner decisions P1, P2; lead decision Q1), the values
// of the application strip, and the links of the Help card. No 'use client': a server component
// and a client component import it.
import {
  DECLARATION_TEXTS,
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
import { UPLOADS_STEP, sectionHref } from '../../lib/drive-paths';
import { displayValue } from './display';
import { uploadStepState } from './upload/declarations';

/**
 * The current step: the query value when it is a section ID or 'uploads'; else the first section
 * that is not complete; else 'uploads'.
 */
export function currentSectionOf(view: DraftView, sectionParam: string | undefined): string {
  const ids = view.form.sections.map((section) => section.id);
  if (sectionParam !== undefined && (ids.includes(sectionParam) || sectionParam === UPLOADS_STEP)) {
    return sectionParam;
  }
  const open = view.sections.find((section) => section.state !== 'complete');
  return open?.id ?? UPLOADS_STEP;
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
  if (sectionId === UPLOADS_STEP) return uploadStepState(view, texts);
  return view.sections.find((section) => section.id === sectionId)?.state ?? 'not_started';
}

/** The IDs of the steps that have a page: the sections of the form, then the upload step. */
function pageSteps(view: DraftView): string[] {
  return [...view.form.sections.map((section) => section.id), UPLOADS_STEP];
}

/**
 * The steps of the stepper: each section of the form, then the upload step, then "Preview and
 * submit" (always `locked`, no href). State (P2): `completed` for a complete step; else
 * `inProgress` for the current step or an `incomplete` step; else `notStarted`. A `completed` or
 * `inProgress` step that is not current has `href` = sectionHref(view.driveCode, id, lang) (OQ1,
 * owner answer of 2026-12-15, PR #80).
 * A `current` that is not a step makes the first step the current step.
 */
export function stepperStepsOf(view: DraftView, current: string, lang: Lang): StepperStep[] {
  const ids = pageSteps(view);
  const currentId = ids.includes(current) ? current : ids[0];
  const steps = ids.map((id): StepperStep => {
    const name =
      id === UPLOADS_STEP
        ? t(lang, 'upload.stepTitle')
        : (view.form.sections.find((section) => section.id === id)?.title[lang] ?? '');
    const state = stateOf(view, id);
    const isCurrent = id === currentId;
    const shown: StepperState =
      state === 'complete'
        ? 'completed'
        : isCurrent || state === 'incomplete'
          ? 'inProgress'
          : 'notStarted';
    return {
      name,
      state: shown,
      current: isCurrent,
      href:
        shown !== 'notStarted' && !isCurrent ? sectionHref(view.driveCode, id, lang) : undefined,
    };
  });
  return [...steps, { name: t(lang, 'apply.step.preview'), state: 'locked', current: false }];
}

/** The number of the step (from 1) and the number of steps (sections + 2). */
export function stepPositionOf(view: DraftView, current: string): { step: number; total: number } {
  const ids = pageSteps(view);
  return { step: Math.max(0, ids.indexOf(current)) + 1, total: ids.length + 1 };
}

export interface StripValues {
  advtNo: string;
  category?: string | undefined;
  /** Paise. */
  feePaise?: number | undefined;
  lastDate: string;
}

/** The category is displayValue of the field PROFILE_FIELDS.category; '' gives no category. */
export function stripOfView(view: DraftView, lang: Lang): StripValues {
  const field = view.form.fields.find((item) => item.id === PROFILE_FIELDS.category);
  const category =
    field === undefined ? '' : displayValue(field, view.values[PROFILE_FIELDS.category], lang);
  return {
    advtNo: view.advertisementNo,
    category: category === '' ? undefined : category,
    feePaise: view.fee === null ? undefined : view.fee.onlinePaise,
    lastDate: view.closesAt,
  };
}

/** No category (P4). */
export function stripOfItem(item: DriveListItem): StripValues {
  return {
    advtNo: item.advertisementNo,
    feePaise: item.fee === null ? undefined : item.fee.onlinePaise,
    lastDate: item.closesAt,
  };
}

/** information `/help#information`, howToApply PORTAL_ROUTES.how, faq, query, each through languageHref. */
export function helpLinksOf(lang: Lang): HelpLinks {
  return {
    information: languageHref('/help#information', lang),
    howToApply: languageHref(PORTAL_ROUTES.how, lang),
    faq: languageHref(PORTAL_ROUTES.faq, lang),
    query: languageHref(PORTAL_ROUTES.query, lang),
  };
}
