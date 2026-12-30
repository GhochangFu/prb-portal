'use client';
// The final submit of the preview step (R1-16). At "Submit application" the page checks the
// checklist, the declaration and the place: errors give the error summary and the text under each
// control, and no request. No error: the POST of the submit with the version of the view. Submitted:
// the confirmation (?section=submitted). A refusal of the server: the field errors, or a notice
// with its links; the ticks and the place stay. draft_changed and profile_changed load the latest
// view (the preview mounts again); the new preview shows their message as visible text (`carried`)
// and the live region reads it.
import { checklistDigestOf, parsePlace, type DraftView } from '@prb/application/form';
import { formatDateTime, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  askDraftPdf,
  submitApplication,
  type DraftPdfState,
  type SubmitResult,
} from '../../../lib/candidate-api.client';
import { SUBMITTED_STEP, applyLogInHref, sectionHref } from '../../../lib/drive-paths';
import { requestSettle, requestSettleWithNotice } from '../ApplyLive';
import {
  DECLARATION_ID,
  DRAFT_ID,
  PLACE_ID,
  checklistErrorOf,
  declarationErrorOf,
  draftErrorOf,
  placeErrorOf,
  submitErrorsOf,
  submitNoticeOf,
  type SubmitNotice,
} from './notice';

type Part = 'checklist' | 'declaration' | 'place' | 'draft';

export interface Submit {
  errors: readonly { field: string; message: string }[];
  notice: SubmitNotice | undefined;
  /**
   * The message of draft_changed or profile_changed after the preview loads again: visible text
   * that takes no focus (the heading has it and the live region reads the message). It goes at the
   * next press of Submit application.
   */
  carried: string | undefined;
  /** Sets `carried` (a stable function: the state setter). */
  carry: (message: string) => void;
  busy: boolean;
  /** The checklist items that the server named as not ticked (checklist_not_ticked); else []. */
  checklistItems: readonly string[];
  errorOf: (field: Part) => string | undefined;
  submit: (form: HTMLFormElement) => void;
  /** R1-153: asks for the draft PDF of the place. undefined: refused, and the page shows why. */
  askDraft: (place: string) => Promise<DraftPdfState | undefined>;
}

/** The ids of the controls of each part of the preview form. */
function belongsTo(field: string, part: Part): boolean {
  switch (part) {
    case 'checklist':
      return field.startsWith('preview-check-');
    case 'declaration':
      return field === DECLARATION_ID;
    case 'place':
      return field === PLACE_ID;
    case 'draft':
      return field === DRAFT_ID;
  }
}

export function useSubmit(options: {
  lang: Lang;
  view: DraftView;
  /** R1-153: the draft PDF is not necessary, or it is open and ticked. */
  draftChecked: () => boolean | Promise<boolean>;
  /** The server refused the draft PDF of the page. */
  onDraftOld: () => void;
}): Submit {
  const { lang, view, draftChecked, onDraftOld } = options;
  const router = useRouter();
  const [errors, setErrors] = useState<readonly { field: string; message: string }[]>([]);
  const [notice, setNotice] = useState<SubmitNotice | undefined>(undefined);
  const [carried, setCarried] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [checklistItems, setChecklistItems] = useState<readonly string[]>([]);
  // true from the start of a run to its end: a second press in this time sends no second request.
  const running = useRef(false);

  // The old errors and the old notice go first, in their own render: the error summary or the
  // notice then mounts again and takes the focus.
  const clear = (): void => {
    flushSync(() => {
      setErrors([]);
      setNotice(undefined);
      setCarried(undefined);
      setChecklistItems([]);
    });
  };

  /** A refusal of the server. true when the page goes to another page. */
  const refused = (result: Exclude<SubmitResult, { status: 'submitted' }>): boolean => {
    switch (result.status) {
      case 'unauthorized':
        window.location.assign(applyLogInHref(view.driveCode, lang));
        return true;
      case 'refused':
        if (result.code === 'draft_changed' || result.code === 'profile_changed') {
          // draft_changed: the latest answers of the server, the preview mounts again with the new
          // version. profile_changed: the values of the boxes changed (the profile, in another
          // window), the preview mounts again with the new values and no tick (its key has the
          // digest). The heading takes the focus, the live region reads the message, and the new
          // preview shows it as visible text (review round 2 fix 1). This preview shows it too,
          // for the case where the refresh does not mount it again.
          const message = t(
            lang,
            result.code === 'draft_changed' ? 'apply.changed' : 'submit.error.profileChanged',
          );
          requestSettleWithNotice(message);
          setCarried(message);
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
        if (result.code === 'draft_pdf_not_confirmed') onDraftOld();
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

  /** true when the page goes to another page: the form then stays busy. */
  const run = async (form: HTMLFormElement): Promise<boolean> => {
    clear();
    const data = new FormData(form);
    const ticked = data.getAll('checklist').filter((item) => typeof item === 'string');
    const found: { field: string; message: string }[] = [];
    const missing = view.checklist.find((item) => !ticked.includes(item.id));
    if (missing !== undefined) found.push(checklistErrorOf(lang, missing.id));
    if (data.get('declaration') === null) found.push(declarationErrorOf(lang));
    const place = parsePlace(data.get('place') ?? '');
    if (!place.ok) found.push(placeErrorOf(lang, place.code));
    const draft = draftChecked();
    if (!(draft === true || (await draft))) found.push(draftErrorOf(lang));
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
    if (result.status === 'submitted') {
      // The confirmation puts the focus on its heading (useSettleOnMount).
      requestSettle();
      router.replace(sectionHref(view.driveCode, SUBMITTED_STEP, lang));
      router.refresh();
      return true;
    }
    return refused(result);
  };

  const askDraft = async (typed: string): Promise<DraftPdfState | undefined> => {
    if (running.current) return undefined;
    clear();
    const place = parsePlace(typed);
    if (!place.ok) {
      setErrors([placeErrorOf(lang, place.code)]);
      return undefined;
    }
    running.current = true;
    setBusy(true);
    const result = await askDraftPdf(view.driveCode, {
      version: view.version,
      place: place.place,
      language: lang,
    });
    if (result.status === 'ok') {
      setBusy(false);
      running.current = false;
      return result.draft;
    }
    if (!refused(result)) running.current = false;
    return undefined;
  };

  return {
    errors,
    notice,
    carried,
    carry: setCarried,
    busy,
    checklistItems,
    errorOf: (part) => errors.find((error) => belongsTo(error.field, part))?.message,
    askDraft,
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
