'use client';
// R1-22 (planner decision P22): the OTP and the save of an edit of a submitted application.
// "Send OTP" asks for 2 codes: 1 by SMS and 1 by e-mail (owner answer Q5 (b) of 2026-12-18; both
// are necessary). "Save changes" verifies the code of each channel that has no token yet (1 time
// each), keeps the 2 tokens in memory, then sends only the changed values with the version of the
// view. A refused save keeps the tokens for the next try, except verification_invalid. An error of
// a code shows under the OTP field of its channel, which takes the focus; each other answer shows a
// notice that takes the focus. The codes and the tokens are never in a URL, a storage, an attribute
// or a log.
// R1-85: a change that makes a document necessary. While its file is missing, "Send OTP" and "Save
// changes" send nothing and show the error summary with a link to the upload row. "Save changes" also
// waits for an upload that runs.
import type { DraftView, FieldIssue } from '@prb/application/form';
import { t, type Lang, type MessageKey } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  requestEditOtp,
  saveEdit,
  verifyEditOtp,
  type EditOtpChannel,
  type EditRefused,
} from '../../../lib/candidate-api.client';
import { applyLogInHref } from '../../../lib/drive-paths';
import { editOutcomeOf, type EditAnswer } from '../../../lib/edit-messages';
import type { EditView } from '../../../lib/edit-view';
import type { FieldConfig } from '../display';
import { readSectionValues } from '../formValues';
import { shownErrorsOf, type ShownError } from '../useDraftSave';

/** The id of box 1 of the OTP field of the SMS code. */
export const EDIT_OTP_ID = 'rb-edit-otp';
/** The name of the 6 boxes of the OTP field of the SMS code: a field ID never has a '-', so no
 *  field has it. */
export const EDIT_OTP_NAME = 'edit-otp';
/** The id of box 1 of the OTP field of the e-mail code. */
export const EDIT_EMAIL_OTP_ID = 'rb-edit-otp-email';
/** The name of the 6 boxes of the OTP field of the e-mail code. */
export const EDIT_EMAIL_OTP_NAME = 'edit-otp-email';

/** The channels in the order of the page. */
const CHANNELS: readonly EditOtpChannel[] = ['sms', 'email'];
const OTP_ID: Readonly<Record<EditOtpChannel, string>> = {
  sms: EDIT_OTP_ID,
  email: EDIT_EMAIL_OTP_ID,
};
const OTP_NAME: Readonly<Record<EditOtpChannel, string>> = {
  sms: EDIT_OTP_NAME,
  email: EDIT_EMAIL_OTP_NAME,
};

const CODE = /^[0-9]{6}$/;
/** The codes that show under an OTP field. */
const CODE_ERRORS = ['otp_invalid', 'verification_invalid', 'too_many_requests'];

export interface EditNotice {
  key: MessageKey;
  tone: 'success' | 'warning' | 'danger';
  /** The rules that a change does not meet (R1-153): the notice shows their texts. */
  rules: readonly string[];
  /** A new number for each notice: the notice takes the focus again. */
  id: number;
}

type ByChannel<T> = Record<EditOtpChannel, T>;

export interface EditControl {
  /** true after an accepted "Send OTP": the 2 OTP fields and "Save changes" show. */
  sent: boolean;
  /** +1 for each accepted send (the resend count of the OTP fields starts again). */
  sendId: number;
  resendAfter: number;
  sending: boolean;
  saving: boolean;
  /** The error under the OTP field of the channel. */
  otpErrorOf: (channel: EditOtpChannel) => string | undefined;
  notice: EditNotice | undefined;
  errors: readonly ShownError[];
  /** A new number for each press that a missing file stops: the summary takes the focus again. */
  errorsId: number;
  errorOf: (fieldId: string) => string | undefined;
  /** Asks for the codes. true when the API accepted it. A second call while a request runs sends
   *  nothing. With a missing file (`missing`) it sends nothing. */
  send: (missing: readonly ShownError[]) => Promise<boolean>;
  save: (
    form: HTMLFormElement,
    fields: readonly FieldConfig[],
    /** The documents with no file, or with an upload that runs: the save sends nothing. */
    unready: readonly ShownError[],
  ) => void;
  /** The text of a refusal of the edit for an upload (R1-85). An old view gives the notice of the
   *  page, and the page loads the latest view. */
  uploadRefused: (refusal: EditRefused) => { text: string; announce: boolean };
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

/** The 6 digits of the OTP field of the channel in the form data. */
function typedCode(data: FormData, channel: EditOtpChannel): string {
  return data
    .getAll(OTP_NAME[channel])
    .map((value) => (typeof value === 'string' ? value : ''))
    .join('');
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
  const [otpErrors, setOtpErrors] = useState<Partial<ByChannel<string>>>({});
  // The OTP field that takes the focus, with a new number for each request.
  const [otpFocus, setOtpFocus] = useState<{ channel: EditOtpChannel; n: number } | null>(null);
  // The OTP fields whose boxes are emptied, with a new number for each request.
  const [clearing, setClearing] = useState<{
    channels: readonly EditOtpChannel[];
    n: number;
  } | null>(null);
  const [notice, setNotice] = useState<EditNotice | undefined>(undefined);
  const [errors, setErrors] = useState<readonly ShownError[]>([]);
  const [errorsId, setErrorsId] = useState(0);
  // The tokens of the verified codes: in memory only. Together they save 1 edit.
  const tokens = useRef<ByChannel<string | null>>({ sms: null, email: null });
  // true from the start of a request to its end: a second press sends no second request.
  const sendRunning = useRef(false);
  const saveRunning = useRef(false);
  const noticeCount = useRef(0);
  const focusCount = useRef(0);

  // After an accepted send and after an error of a code, box 1 of the OTP field takes the focus.
  useEffect(() => {
    if (otpFocus !== null) document.getElementById(OTP_ID[otpFocus.channel])?.focus();
  }, [otpFocus]);
  // After a wrong code and after new codes the boxes are empty: a full box of 1 digit takes no
  // new key, so the candidate could not type a new code (as the boxes of the account pages). A
  // layout effect: the boxes are empty in the same commit that shows them, so a code typed (or
  // pasted) right after they show is never cleared later.
  useLayoutEffect(() => {
    if (clearing === null) return;
    for (const channel of clearing.channels) {
      for (const box of Array.from(document.getElementsByName(OTP_NAME[channel]))) {
        if (box instanceof HTMLInputElement) box.value = '';
      }
    }
    const first = clearing.channels[0];
    if (first !== undefined) document.getElementById(OTP_ID[first])?.focus();
  }, [clearing]);

  const focusOtp = (channel: EditOtpChannel): void => {
    focusCount.current += 1;
    setOtpFocus({ channel, n: focusCount.current });
  };

  const clearBoxes = (channels: readonly EditOtpChannel[]): void => {
    focusCount.current += 1;
    setClearing({ channels, n: focusCount.current });
  };

  const show = (key: MessageKey, tone: EditNotice['tone'], rules: readonly string[] = []): void => {
    noticeCount.current += 1;
    setNotice({ key, tone, rules, id: noticeCount.current });
  };

  /** The answer of a refused call; `channel` is the channel of a refused verify. */
  const refused = (
    answer: EditAnswer,
    issues: readonly FieldIssue[],
    channel?: EditOtpChannel,
    rules?: readonly string[],
  ): void => {
    const outcome = editOutcomeOf(answer);
    const code = codeOf(answer);
    if (outcome.kind === 'logIn') {
      window.location.assign(applyLogInHref(driveCode, lang));
      return;
    }
    if (code === 'verification_invalid') tokens.current = { sms: null, email: null };
    if (sent && code !== null && CODE_ERRORS.includes(code)) {
      // The error of a code of 1 channel shows under its field; verification_invalid of a save
      // shows under the first field.
      const target = channel ?? 'sms';
      const key: MessageKey =
        code === 'otp_invalid' && target === 'email' ? 'edit.error.otpEmail' : outcome.key;
      setOtpErrors({ [target]: t(lang, key) });
      if (code === 'otp_invalid') clearBoxes([target]);
      else focusOtp(target);
      return;
    }
    if (code === 'draft_invalid') setErrors(shownErrorsOf(lang, edit.view.form, issues));
    show(outcome.key, outcome.kind === 'reload' ? 'warning' : 'danger', rules);
    if (outcome.kind === 'reload') router.refresh();
  };

  const clear = (): void => {
    setNotice(undefined);
    setOtpErrors({});
    setErrors([]);
  };

  /** true: a file is missing or its upload runs, and the error summary shows it. */
  const stopped = (missing: readonly ShownError[]): boolean => {
    if (missing.length === 0) return false;
    clear();
    setErrors(missing);
    setErrorsId((n) => n + 1);
    return true;
  };

  const uploadRefused = (refusal: EditRefused): { text: string; announce: boolean } => {
    const outcome = editOutcomeOf(refusal.answer);
    if (outcome.kind === 'logIn') return { text: t(lang, 'edit.error.generic'), announce: true };
    if (outcome.kind === 'reload') {
      show(outcome.key, 'warning');
      router.refresh();
      return { text: t(lang, outcome.key), announce: false };
    }
    if (refusal.issues.length > 0) {
      setErrors(shownErrorsOf(lang, edit.view.form, refusal.issues));
    }
    return { text: t(lang, outcome.key), announce: true };
  };

  const send = async (missing: readonly ShownError[]): Promise<boolean> => {
    if (sendRunning.current || stopped(missing)) return false;
    sendRunning.current = true;
    setSending(true);
    clear();
    try {
      const result = await requestEditOtp(driveCode);
      if (result.ok) {
        // New codes: the tokens of older codes are not used.
        tokens.current = { sms: null, email: null };
        setSent(true);
        setResendAfter(result.value.resendAfterSeconds);
        setSendId((n) => n + 1);
        clearBoxes(CHANNELS);
        return true;
      }
      if (codeOf(result.answer) === 'too_many_requests') {
        show('edit.error.otpWait', 'danger');
        return false;
      }
      // P16: an account with no e-mail address cannot get the e-mail code.
      if (codeOf(result.answer) === 'email_required') {
        show('edit.error.emailRequired', 'danger');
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
    const missing = CHANNELS.filter((channel) => tokens.current[channel] === null);
    // Both codes are necessary: a field with no full code stops the save before any verify.
    const incomplete = missing.find((channel) => !CODE.test(typedCode(data, channel)));
    if (incomplete !== undefined) {
      setOtpErrors({ [incomplete]: t(lang, 'otp.legend') });
      focusOtp(incomplete);
      return;
    }
    for (const channel of missing) {
      const verified = await verifyEditOtp(driveCode, channel, typedCode(data, channel));
      if (!verified.ok) {
        refused(verified.answer, verified.issues, channel);
        return;
      }
      tokens.current[channel] = verified.value.verificationToken;
    }
    const { sms, email } = tokens.current;
    if (sms === null || email === null) return;
    const result = await saveEdit(driveCode, {
      version: edit.version,
      changes,
      smsToken: sms,
      emailToken: email,
    });
    if (result.ok) {
      // The tokens saved 1 edit: they are gone.
      tokens.current = { sms: null, email: null };
      setSent(false);
      show('edit.saved', 'success');
      router.refresh();
      return;
    }
    refused(result.answer, result.issues, undefined, result.rules);
  };

  return {
    sent,
    sendId,
    resendAfter,
    sending,
    saving,
    otpErrorOf: (channel) => otpErrors[channel],
    notice,
    errors,
    errorsId,
    errorOf: (fieldId) => errors.find((error) => error.fieldId === fieldId)?.message,
    send,
    uploadRefused,
    save: (form, fields, unready) => {
      if (saveRunning.current || stopped(unready)) return;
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
