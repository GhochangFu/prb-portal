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
import { t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { saveDraftSection } from '../../lib/candidate-api.client';
import { focusSectionHeading, requestSettle, useAnnounce } from './ApplyLive';
import { savedTimeOf } from './display';
import { UPLOADS_STEP, applyLogInHref, sectionHref } from '../../lib/drive-paths';
import { readSectionValues } from './formValues';
import { fieldErrorText } from './messages';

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
  return { values, fromProfile: view.fromProfile, allowedOptions: view.allowedOptions };
}

/** The fields of the section that the candidate answers (not from the profile). */
export function answerFields(view: DraftView, sectionId: string): FormModel['fields'] {
  return view.form.fields.filter(
    (field) => field.section === sectionId && !view.fromProfile.includes(field.id),
  );
}

/** The id of the control of a field: the day box of a date, else the field ID. */
function controlId(form: FormModel, fieldId: string): string {
  const field = form.fields.find((item) => item.id === fieldId);
  if (field === undefined) return 'rb-apply-form';
  return field.type === 'date' ? `${field.id}-day` : field.id;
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
  const announce = useAnnounce();
  const [errors, setErrors] = useState<readonly ShownError[]>([]);
  const [notice, setNotice] = useState<
    'changed' | 'failed' | 'unavailable' | 'too_large' | undefined
  >(undefined);
  const [profileMissing, setProfileMissing] = useState<readonly ProfileSection[] | undefined>(
    undefined,
  );
  const [busy, setBusy] = useState(false);

  const show = (issues: readonly FieldIssue[]): void => {
    setErrors(
      issues.map((issue) => ({
        field: controlId(view.form, issue.fieldId),
        fieldId: issue.fieldId,
        message: fieldErrorText(lang, issue, view.form),
      })),
    );
  };

  /** The section after this one; after the last section the upload step (R1-15). */
  const nextSection = (): string => {
    const ids = view.form.sections.map((section) => section.id);
    return ids[ids.indexOf(sectionId) + 1] ?? UPLOADS_STEP;
  };

  const run = async (form: HTMLFormElement): Promise<void> => {
    // The old errors go first, in their own render: the error summary then mounts again and
    // takes the focus, also when the new errors have the same number.
    flushSync(() => {
      setNotice(undefined);
      setProfileMissing(undefined);
      setErrors([]);
    });
    const values = readSectionValues(new FormData(form), answerFields(view, sectionId));
    const checked = checkSection(rules, sectionId, values, view.values, profileOf(view));
    if (checked.issues.length > 0) {
      show(checked.issues);
      return;
    }
    setBusy(true);
    const result = await saveDraftSection(view.driveCode, sectionId, {
      version: view.version,
      values,
    });
    switch (result.status) {
      case 'saved': {
        const next = nextSection();
        const saved = result.view;
        const message = saved.sections.every((section) => section.state === 'complete')
          ? t(lang, 'apply.allSaved')
          : saved.savedAt === null
            ? undefined
            : t(lang, 'apply.savedAt', { time: savedTimeOf(saved.savedAt, lang) });
        if (next === sectionId && saved.version === view.version) {
          // The same section with the same version: no form mounts again.
          focusSectionHeading();
          if (message !== undefined) announce(message);
        } else {
          // The form of the section that comes takes the focus and announces the message.
          requestSettle(message);
        }
        router.push(sectionHref(view.driveCode, next, lang));
        router.refresh();
        break;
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
        router.refresh();
        break;
      case 'profile_incomplete':
        // The profile misses a value that the draft needs: the link to the profile shows.
        setProfileMissing(result.missingSections);
        break;
      case 'unauthorized':
        window.location.assign(applyLogInHref(view.driveCode, lang));
        return;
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
  };

  return {
    errors,
    notice,
    profileMissing,
    busy,
    errorOf: (fieldId) => errors.find((error) => error.fieldId === fieldId)?.message,
    submit: (form) => {
      if (busy) return;
      void run(form);
    },
  };
}
