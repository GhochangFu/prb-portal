'use client';
// R1-22 (planner decision P22): the OTP and the save of an edit of a submitted application.
// "Send OTP" asks for a code by SMS. "Save changes" verifies the code (1 time), keeps the token in
// memory, then sends only the changed values with the version of the view. A refused save keeps
// the token for the next try, except verification_invalid. An error of the code shows under the
// OTP field, which takes the focus; each other answer shows a notice that takes the focus. The
// code and the token are never in a URL, a storage, an attribute or a log.
import type { DraftView, FieldIssue } from '@prb/application/form';
import { t, type Lang, type MessageKey } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { requestEditOtp, saveEdit, verifyEditOtp } from '../../../lib/candidate-api.client';
import { applyLogInHref } from '../../../lib/drive-paths';
import { editOutcomeOf, type EditAnswer } from '../../../lib/edit-messages';
import type { EditView } from '../../../lib/edit-view';
import type { FieldConfig } from '../display';
import { readSectionValues } from '../formValues';
import { shownErrorsOf, type ShownError } from '../useDraftSave';

/** The id of box 1 of the OTP field. */
export const EDIT_OTP_ID = 'rb-edit-otp';
/** The name of the 6 boxes of the OTP field: a field ID never has a '-', so no field has it. */
export const EDIT_OTP_NAME = 'edit-otp';

const CODE = /^[0-9]{6}$/;
/** The codes that show under the OTP field. */
const CODE_ERRORS = ['otp_invalid', 'verification_invalid', 'too_many_requests'];

export interface EditNotice {
  key: MessageKey;
  tone: 'success' | 'warning' | 'danger';
  /** A new number for each notice: the notice takes the focus again. */
  id: number;
}

export interface EditControl {
  /** true after an accepted "Send OTP": the OTP field and "Save changes" show. */
  sent: boolean;
  /** +1 for each accepted send (the resend count of the OTP field starts again). */
  sendId: number;
  resendAfter: number;
  sending: boolean;
  saving: boolean;
  otpError: string | undefined;
  notice: EditNotice | undefined;
  errors: readonly ShownError[];
  errorOf: (fieldId: string) => string | undefined;
  /** Asks for a code. true when the API accepted it. */
  send: () => Promise<boolean>;
  save: (form: HTMLFormElement, fields: readonly FieldConfig[]) => void;
}

/** The changed values of the fields: a new value, or null for a removed value. */
export function changesOf(
  view: DraftView,
  fields: readonly FieldConfig[],
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const field of fields) {
    const before = Object.hasOwn(view.values, field.id) ? view.values[field.id] : undefined;
    const after = Object.hasOwn(values, field.id) ? values[field.id] : undefined;
    if (after === before) continue;
    // Each key is a field ID of a parsed configuration: never __proto__.
    changes[field.id] = after ?? null;
  }
  return changes;
}

function codeOf(answer: EditAnswer): string | null {
  return 'network' in answer ? null : answer.code;
}

export function useEdit(options: { lang: Lang; edit: EditView }): EditControl {
  const { lang, edit } = options;
  const driveCode = edit.view.driveCode;
  const router = useRouter();
  const [sent, setSent] = useState(false);
  const [sendId, setSendId] = useState(0);
  const [resendAfter, setResendAfter] = useState(0);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [otpError, setOtpError] = useState<string | undefined>(undefined);
  const [otpFocus, setOtpFocus] = useState(0);
  const [clearCount, setClearCount] = useState(0);
  const [notice, setNotice] = useState<EditNotice | undefined>(undefined);
  const [errors, setErrors] = useState<readonly ShownError[]>([]);
  // The token of the verified code: in memory only. It saves 1 edit.
  const token = useRef<string | null>(null);
  // true from the start of a request to its end: a second press sends no second request.
  const sendRunning = useRef(false);
  const saveRunning = useRef(false);
  const noticeCount = useRef(0);

  // After an accepted send and after an error of the code, box 1 of the OTP field takes the focus.
  useEffect(() => {
    if (sendId > 0 || otpFocus > 0) document.getElementById(EDIT_OTP_ID)?.focus();
  }, [sendId, otpFocus]);
  // After a wrong code and after a new code the 6 boxes are empty: a full box of 1 digit takes no
  // new key, so the candidate could not type a new code (as the boxes of the account pages). A
  // layout effect: the boxes are empty in the same commit that shows them, so a code typed (or
  // pasted) right after they show is never cleared later.
  useLayoutEffect(() => {
    if (clearCount === 0) return;
    for (const box of Array.from(document.getElementsByName(EDIT_OTP_NAME))) {
      if (box instanceof HTMLInputElement) box.value = '';
    }
    document.getElementById(EDIT_OTP_ID)?.focus();
  }, [clearCount]);

  const show = (key: MessageKey, tone: EditNotice['tone']): void => {
    noticeCount.current += 1;
    setNotice({ key, tone, id: noticeCount.current });
  };

  /** The answer of a refused call. */
  const refused = (answer: EditAnswer, issues: readonly FieldIssue[]): void => {
    const outcome = editOutcomeOf(answer);
    const code = codeOf(answer);
    if (outcome.kind === 'logIn') {
      window.location.assign(applyLogInHref(driveCode, lang));
      return;
    }
    if (code === 'verification_invalid') token.current = null;
    if (sent && code !== null && CODE_ERRORS.includes(code)) {
      setOtpError(t(lang, outcome.key));
      setOtpFocus((n) => n + 1);
      if (code === 'otp_invalid') setClearCount((n) => n + 1);
      return;
    }
    if (code === 'draft_invalid') setErrors(shownErrorsOf(lang, edit.view.form, issues));
    show(outcome.key, outcome.kind === 'reload' ? 'warning' : 'danger');
    if (outcome.kind === 'reload') router.refresh();
  };

  const clear = (): void => {
    setNotice(undefined);
    setOtpError(undefined);
    setErrors([]);
  };

  const send = async (): Promise<boolean> => {
    if (sendRunning.current) return false;
    sendRunning.current = true;
    setSending(true);
    clear();
    try {
      const result = await requestEditOtp(driveCode);
      if (result.ok) {
        // A new code: the token of an older code is not used.
        token.current = null;
        setSent(true);
        setResendAfter(result.value.resendAfterSeconds);
        setSendId((n) => n + 1);
        setClearCount((n) => n + 1);
        return true;
      }
      if (codeOf(result.answer) === 'too_many_requests') {
        show('edit.error.otpWait', 'danger');
        return false;
      }
      refused(result.answer, result.issues);
      return false;
    } finally {
      sendRunning.current = false;
      setSending(false);
    }
  };

  const run = async (form: HTMLFormElement, fields: readonly FieldConfig[]): Promise<void> => {
    const data = new FormData(form);
    const changes = changesOf(edit.view, fields, readSectionValues(data, fields));
    if (Object.keys(changes).length === 0) {
      show('edit.error.noChange', 'danger');
      return;
    }
    if (token.current === null) {
      const code = data
        .getAll(EDIT_OTP_NAME)
        .map((value) => (typeof value === 'string' ? value : ''))
        .join('');
      if (!CODE.test(code)) {
        setOtpError(t(lang, 'otp.legend'));
        setOtpFocus((n) => n + 1);
        return;
      }
      const verified = await verifyEditOtp(driveCode, code);
      if (!verified.ok) {
        refused(verified.answer, verified.issues);
        return;
      }
      token.current = verified.value.verificationToken;
    }
    const result = await saveEdit(driveCode, {
      version: edit.version,
      changes,
      verificationToken: token.current,
    });
    if (result.ok) {
      // The token saved 1 edit: it is gone.
      token.current = null;
      setSent(false);
      show('edit.saved', 'success');
      router.refresh();
      return;
    }
    refused(result.answer, result.issues);
  };

  return {
    sent,
    sendId,
    resendAfter,
    sending,
    saving,
    otpError,
    notice,
    errors,
    errorOf: (fieldId) => errors.find((error) => error.fieldId === fieldId)?.message,
    send,
    save: (form, fields) => {
      if (saveRunning.current) return;
      saveRunning.current = true;
      setSaving(true);
      clear();
      void run(form, fields).finally(() => {
        saveRunning.current = false;
        setSaving(false);
      });
    },
  };
}
