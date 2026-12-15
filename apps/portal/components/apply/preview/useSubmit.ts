'use client';
// The final submit of the preview step (R1-16). At "Submit application" the page checks the
// checklist, the declaration and the place: errors give the error summary and the text under each
// control, and no request. No error: the POST of the submit with the version of the view. Submitted:
// the confirmation (?section=submitted). A refusal of the server: the field errors, or a notice
// with its links; the ticks and the place stay. draft_changed and profile_changed load the latest
// view (the preview mounts again).
import { checklistDigestOf, parsePlace, type DraftView } from '@prb/application/form';
import { formatDateTime, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { submitApplication } from '../../../lib/candidate-api.client';
import { SUBMITTED_STEP, applyLogInHref, sectionHref } from '../../../lib/drive-paths';
import { requestSettle } from '../ApplyLive';
import {
  DECLARATION_ID,
  PLACE_ID,
  checklistErrorOf,
  declarationErrorOf,
  placeErrorOf,
  submitErrorsOf,
  submitNoticeOf,
  type SubmitNotice,
} from './notice';

export interface Submit {
  errors: readonly { field: string; message: string }[];
  notice: SubmitNotice | undefined;
  busy: boolean;
  /** The checklist items that the server named as not ticked (checklist_not_ticked); else []. */
  checklistItems: readonly string[];
  errorOf: (field: 'checklist' | 'declaration' | 'place') => string | undefined;
  submit: (form: HTMLFormElement) => void;
}

/** The ids of the controls of each part of the preview form. */
function belongsTo(field: string, part: 'checklist' | 'declaration' | 'place'): boolean {
  switch (part) {
    case 'checklist':
      return field.startsWith('preview-check-');
    case 'declaration':
      return field === DECLARATION_ID;
    case 'place':
      return field === PLACE_ID;
  }
}

export function useSubmit(options: { lang: Lang; view: DraftView }): Submit {
  const { lang, view } = options;
  const router = useRouter();
  const [errors, setErrors] = useState<readonly { field: string; message: string }[]>([]);
  const [notice, setNotice] = useState<SubmitNotice | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [checklistItems, setChecklistItems] = useState<readonly string[]>([]);
  // true from the start of a run to its end: a second press in this time sends no second request.
  const running = useRef(false);

  /** true when the page goes to another page: the form then stays busy. */
  const run = async (form: HTMLFormElement): Promise<boolean> => {
    // The old errors and the old notice go first, in their own render: the error summary or the
    // notice then mounts again and takes the focus.
    flushSync(() => {
      setErrors([]);
      setNotice(undefined);
      setChecklistItems([]);
    });
    const data = new FormData(form);
    const ticked = data.getAll('checklist').filter((item) => typeof item === 'string');
    const found: { field: string; message: string }[] = [];
    const missing = view.checklist.find((item) => !ticked.includes(item.id));
    if (missing !== undefined) found.push(checklistErrorOf(lang, missing.id));
    if (data.get('declaration') === null) found.push(declarationErrorOf(lang));
    const place = parsePlace(data.get('place') ?? '');
    if (!place.ok) found.push(placeErrorOf(lang, place.code));
    if (found.length > 0 || !place.ok) {
      setErrors(found);
      return false;
    }
    setBusy(true);
    const result = await submitApplication(view.driveCode, {
      version: view.version,
      checklist: view.checklist.map((item) => item.id),
      declaration: true,
      place: place.place,
      language: lang,
      // The values that the boxes show (owner decision OQ6): the server refuses with
      // profile_changed when the profile changed them since the page was read.
      checklistDigest: checklistDigestOf(view),
    });
    switch (result.status) {
      case 'submitted':
        // The confirmation puts the focus on its heading (useSettleOnMount).
        requestSettle();
        router.replace(sectionHref(view.driveCode, SUBMITTED_STEP, lang));
        router.refresh();
        return true;
      case 'unauthorized':
        window.location.assign(applyLogInHref(view.driveCode, lang));
        return true;
      case 'refused':
        if (result.code === 'draft_changed') {
          // The latest answers of the server: the preview mounts again with the new version.
          requestSettle(t(lang, 'apply.changed'));
          router.refresh();
          break;
        }
        if (result.code === 'profile_changed') {
          // The values of the boxes changed (the profile, in another window): the preview mounts
          // again with the new values and no tick (its key has the digest); the heading takes the
          // focus and the live region reads the message.
          requestSettle(t(lang, 'submit.error.profileChanged'));
          router.refresh();
          break;
        }
        if (result.code === 'drive_not_open') {
          // The page then shows the answers with no control: its notice takes the focus and the
          // live region reads the text (ClosedNotice).
          requestSettle(t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) }));
          router.refresh();
          break;
        }
        setErrors(submitErrorsOf(lang, view, result));
        setNotice(submitNoticeOf(lang, view, result));
        break;
      case 'checklist_not_ticked':
        // The boxes that the server named are invalid, also when they are ticked on the page.
        setChecklistItems(result.items);
        setErrors(submitErrorsOf(lang, view, result));
        break;
      default:
        setErrors(submitErrorsOf(lang, view, result));
        setNotice(submitNoticeOf(lang, view, result));
    }
    setBusy(false);
    return false;
  };

  return {
    errors,
    notice,
    busy,
    checklistItems,
    errorOf: (part) => errors.find((error) => belongsTo(error.field, part))?.message,
    submit: (form) => {
      if (busy || running.current) return;
      running.current = true;
      void run(form).then(
        (navigating) => {
          if (!navigating) running.current = false;
        },
        () => {
          running.current = false;
          setBusy(false);
        },
      );
    },
  };
}
