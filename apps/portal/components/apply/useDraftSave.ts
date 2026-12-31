'use client';
// The save of 1 section of the application draft (R1-14). At "Save and continue" the check of
// @prb/application runs in the browser with the rules of the form of the view: errors give the
// error summary and the text under each field, and no request. No error: the PUT of the section
// with the version of the view. Saved: the next section (P13), after the last section the upload
// step (R1-15).
import {
  checkSection,
  type DraftView,
  type FieldIssue,
  type FormModel,
  type formRulesOf,
  type ProfileFormValues,
} from '@prb/application/form';
import type { ProfileSection } from '@prb/eligibility';
import { formatDateTime, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { saveDraftSection } from '../../lib/candidate-api.client';
import { requestSettle } from './ApplyLive';
import { UPLOADS_STEP, applyLogInHref, sectionHref } from '../../lib/drive-paths';
import { isProfileField } from './display';
import { browserDayOf } from '../../lib/browser-day';
import { readSectionValues } from './formValues';
import { brokenRuleText, fieldErrorText } from './messages';
import { formStepsOf } from './steps';

export interface ShownError {
  /** The id of the control that the error summary links to. */
  field: string;
  /** The field ID of the configuration; '' for an error of the whole section. */
  fieldId: string;
  message: string;
}

export interface DraftSave {
  errors: readonly ShownError[];
  notice: 'changed' | 'failed' | 'unavailable' | 'too_large' | undefined;
  /** The profile sections to complete after a save refused with 409 profile_incomplete. */
  profileMissing: readonly ProfileSection[] | undefined;
  busy: boolean;
  /** The error text of the field with the ID, or undefined. */
  errorOf: (fieldId: string) => string | undefined;
  submit: (form: HTMLFormElement) => void;
}

/** The answers of the profile of the view: the arguments of checkSection. */
export function profileOf(view: DraftView): ProfileFormValues {
  const values: ProfileFormValues['values'] = {};
  for (const key of view.fromProfile) {
    // Each key is a field ID of the configuration: never __proto__.
    const value = Object.hasOwn(view.values, key) ? view.values[key] : undefined;
    if (value !== undefined) values[key] = value;
  }
  // R1-152: also the year of a field that is hidden now: it shows when an answer changes.
  for (const [key, year] of Object.entries(view.examYears ?? {})) {
    if (year !== null) values[key] = year;
  }
  return {
    values,
    fromProfile: view.fromProfile,
    allowedOptions: view.allowedOptions,
    ...(view.examYears === undefined ? {} : { examYears: view.examYears }),
  };
}

/** The fields of the section that the candidate answers (not from the profile, not an exam year). */
export function answerFields(view: DraftView, sectionId: string): FormModel['fields'] {
  return view.form.fields.filter(
    (field) => field.section === sectionId && !isProfileField(view, field.id),
  );
}

/** The id of the control of a field: the day box of a date, else the field ID. */
function controlId(form: FormModel, fieldId: string): string {
  const field = form.fields.find((item) => item.id === fieldId);
  if (field === undefined) return 'rb-apply-form';
  return field.type === 'date' ? `${field.id}-day` : field.id;
}

/**
 * The errors that show: 1 for each field ID that is not '' (the first issue of the field, in the
 * order of the check), and each issue with the field ID '' (R1-59 W6).
 */
export function shownErrorsOf(
  lang: Lang,
  form: FormModel,
  issues: readonly FieldIssue[],
  examYears?: DraftView['examYears'],
): ShownError[] {
  const seen = new Set<string>();
  const shown: ShownError[] = [];
  for (const issue of issues) {
    if (issue.fieldId !== '') {
      if (seen.has(issue.fieldId)) continue;
      seen.add(issue.fieldId);
    }
    shown.push({
      field: controlId(form, issue.fieldId),
      fieldId: issue.fieldId,
      message:
        // R1-152: the candidate does not enter a missing year here.
        issue.code === 'required' && examYears?.[issue.fieldId] === null
          ? t(lang, 'apply.examYear.required', {
              label: form.fields.find((item) => item.id === issue.fieldId)?.label[lang] ?? '',
            })
          : fieldErrorText(lang, issue, form),
    });
  }
  return shown;
}

/** An answer that breaks a rule, with the text of the rule. */
export interface BrokenRule extends ShownError {
  rule: string;
}

/** The rules that are not met, each at the answer that breaks it (R1-157). */
export function brokenRulesOf(lang: Lang, view: DraftView): BrokenRule[] {
  return view.eligibility.rules
    .filter((rule) => rule.outcome === 'does_not_meet')
    .map((rule) => ({
      field: controlId(view.form, rule.fieldId ?? ''),
      fieldId: rule.fieldId ?? '',
      rule: brokenRuleText(lang, rule),
      message: t(lang, 'apply.error.rule', { rule: brokenRuleText(lang, rule) }),
    }));
}

export function useDraftSave(options: {
  lang: Lang;
  view: DraftView;
  sectionId: string;
  /** formRulesOf(view.form) */
  rules: ReturnType<typeof formRulesOf>;
}): DraftSave {
  const { lang, view, sectionId, rules } = options;
  const router = useRouter();
  const [errors, setErrors] = useState<readonly ShownError[]>([]);
  const [notice, setNotice] = useState<
    'changed' | 'failed' | 'unavailable' | 'too_large' | undefined
  >(undefined);
  const [profileMissing, setProfileMissing] = useState<readonly ProfileSection[] | undefined>(
    undefined,
  );
  const [busy, setBusy] = useState(false);
  // true from the start of a run to its end: a second press in this time sends no second request
  // (the state `busy` changes only at the next render).
  const running = useRef(false);
  // R1-157: the answers are saved and the page stays. The next save needs the new version of the view.
  const waiting = useRef(false);
  useEffect(() => {
    if (!waiting.current) return;
    waiting.current = false;
    running.current = false;
    setBusy(false);
  }, [view.version]);

  const show = (issues: readonly FieldIssue[]): void => {
    setErrors(shownErrorsOf(lang, view.form, issues, view.examYears));
  };

  /** The section after this one; after the last section the upload step (R1-15). */
  const nextSection = (): string => {
    const ids = formStepsOf(view).map((section) => section.id);
    return ids[ids.indexOf(sectionId) + 1] ?? UPLOADS_STEP;
  };

  /** true when the page goes to another step: the form then stays busy. */
  const run = async (form: HTMLFormElement): Promise<boolean> => {
    // The old errors go first, in their own render: the error summary then mounts again and
    // takes the focus, also when the new errors have the same number.
    flushSync(() => {
      setNotice(undefined);
      setProfileMissing(undefined);
      setErrors([]);
    });
    const values = readSectionValues(new FormData(form), answerFields(view, sectionId));
    const checked = checkSection(
      rules,
      sectionId,
      values,
      view.values,
      profileOf(view),
      browserDayOf(view),
    );
    if (checked.issues.length > 0) {
      show(checked.issues);
      return false;
    }
    setBusy(true);
    const result = await saveDraftSection(view.driveCode, sectionId, {
      version: view.version,
      values,
    });
    switch (result.status) {
      case 'saved': {
        const own = new Set(answerFields(view, sectionId).map((field) => field.id));
        const broken = brokenRulesOf(lang, result.view).filter(({ fieldId }) => own.has(fieldId));
        if (broken.length > 0) {
          // R1-157: the candidate cannot apply with this answer. The page says it now, and not at the
          // submit after all uploads.
          setErrors(broken);
          waiting.current = result.view.version !== view.version;
          // R1-158: the section is saved. An address with no section opens the first step that is not
          // complete, so the refresh would show the next step.
          router.replace(sectionHref(view.driveCode, sectionId, lang), { scroll: false });
          router.refresh();
          if (waiting.current) return true;
          break;
        }
        const next = nextSection();
        // The form of the next step takes the focus (useSettleOnMount). The step card of the next
        // step shows the saved text in its head (W4); the upload step has a step card too (R1-60
        // P21).
        requestSettle(undefined, true);
        router.push(sectionHref(view.driveCode, next, lang));
        router.refresh();
        // The page goes to the next step: this form stays busy and sends nothing more, so a
        // double press sends 1 request (TC-R1-59-33).
        return true;
      }
      case 'invalid':
        show(result.fields);
        break;
      case 'changed':
        // The latest answers of the server replace the fields of this section.
        setNotice('changed');
        requestSettle(t(lang, 'apply.changed'));
        router.replace(sectionHref(view.driveCode, sectionId, lang));
        router.refresh();
        break;
      case 'closed':
        // 409 drive_not_open: the page then shows the answers with no control. Its notice takes
        // the focus and the live region reads the text (ClosedNotice), as after the submit.
        requestSettle(t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) }));
        router.refresh();
        break;
      case 'profile_incomplete':
        // The profile misses a value that the draft needs: the link to the profile shows.
        setProfileMissing(result.missingSections);
        break;
      case 'submitted':
        // The application was submitted in another window (R1-16): the page shows it. The
        // heading of the confirmation takes the focus and the live region reads the lock.
        requestSettle(t(lang, view.editWindow === null ? 'submit.locked' : 'submit.lockedEdit'));
        router.refresh();
        return true;
      case 'unauthorized':
        window.location.assign(applyLogInHref(view.driveCode, lang));
        return true;
      case 'too_large':
        // The answers together are larger than the size limit of a draft (R1-14 review).
        setNotice('too_large');
        break;
      case 'unavailable':
        // The drive database does not answer: try again later (R1-14 review nit 1).
        setNotice('unavailable');
        break;
      case 'failed':
        setNotice('failed');
        break;
    }
    setBusy(false);
    return false;
  };

  return {
    errors,
    notice,
    profileMissing,
    busy,
    errorOf: (fieldId) => errors.find((error) => error.fieldId === fieldId)?.message,
    submit: (form) => {
      if (busy || running.current) return;
      running.current = true;
      void run(form).then(
        (navigating) => {
          if (!navigating) running.current = false;
        },
        () => {
          running.current = false;
        },
      );
    },
  };
}
