'use client';
// The completion of a contact change that a staff member opened (R1-105): the registration number
// and the date of birth, the 2 codes, the end. The page is the same with and without a request, an
// account or a wait: it never shows a contact value and never tells which of them is missing. The
// values and the codes are only in the memory of this component (never in a URL or a storage).
import {
  Button,
  DateOfBirth,
  Icon,
  languageHref,
  OtpInput,
  PageHeader,
  t,
  TextField,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import { type ReactElement, type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { completeContactRequest, requestContactCodes } from '../../lib/account-api.client';
import { formatWait } from '../../lib/account-format';
import { ACCOUNT_ROUTES, logInHrefFor } from '../../lib/account-paths';
import { checkDateOfBirth, checkRegistrationNo } from '../../lib/account-rules';
import { withBotCheck } from '../../lib/bot-check.client';
import { useHydrated } from '../../lib/use-hydrated';
import { useUnmountSignal } from '../../lib/use-unmount-signal';
import { AccountFrame } from './AccountFrame';
import { EmailCodeHint } from './EmailCodeHint';
import { FormAlert, HelpLine, NoScriptNotice, StatusLine, StepHeading } from './FormParts';
import { at, type AccountErrorMessage } from './messages';
import { useDocumentTitle } from './useDocumentTitle';
import { useOtp } from './useOtp';

type Step = 'person' | 'codes' | 'done';

interface FieldError {
  field: 'registrationNo' | 'dob-day' | 'mobileCode' | 'emailCode';
  message: string;
}

/** The tries of 1 set of 2 codes: PAIR_MAX_TRIES of @prb/notify (a test keeps them equal). */
const MAX_TRIES = 5;
const CODE = /^[0-9]{6}$/;
const NO_PERSON = { registrationNo: '', day: '', month: '', year: '' };

// The texts of useOtp are for 1 code: this flow has its own for the 2 codes.
const PAIR_KEYS: Readonly<Record<string, MessageKey>> = {
  'account.error.otpWrongSms': 'contactRequest.error.codes',
  'account.error.otpNoTries': 'contactRequest.error.noTries',
  'account.error.otpExpired': 'contactRequest.error.expired',
};

function valueOf(data: FormData, name: string): string {
  return data
    .getAll(name)
    .map((value) => (typeof value === 'string' ? value : ''))
    .join('');
}

export function ContactRequestFlow(props: { lang: Lang; helpline: string }): ReactElement {
  const { lang, helpline } = props;
  const hydrated = useHydrated();
  const action = languageHref(ACCOUNT_ROUTES.contactRequest, lang);
  const title = t(lang, 'contactRequest.title');
  const [step, setStep] = useState<Step>('person');
  // The values as typed, for "Change these details".
  const [typed, setTyped] = useState(NO_PERSON);
  // The checked values: the 2 calls send the same values.
  const person = useRef({ registrationNo: '', dateOfBirth: '' });
  const [fieldErrors, setFieldErrors] = useState<FieldError[]>([]);
  // The last completion had no clear answer: the change can be saved or not.
  const [unknown, setUnknown] = useState(false);
  // +1 for each submit: the error box mounts again and takes the focus.
  const [attempt, setAttempt] = useState(0);
  const unmountSignal = useUnmountSignal();

  const control = useOtp({
    lang,
    channel: 'sms',
    maxTries: MAX_TRIES,
    digits: 12,
    send: (onSolving) => {
      setUnknown(false);
      return withBotCheck(
        'otp_request',
        (botCheck) => requestContactCodes({ ...person.current, ...(botCheck ? { botCheck } : {}) }),
        onSolving,
        unmountSignal(),
      );
    },
    verify: async (codes) => {
      const result = await completeContactRequest({
        ...person.current,
        mobileCode: codes.slice(0, 6),
        emailCode: codes.slice(6),
      });
      setUnknown(!result.ok && result.kind === 'unavailable');
      // The completion gives no token.
      return result.ok ? { ok: true, value: { verificationToken: '' } } : result;
    },
    sendContext: 'otpRequest',
    verifyContext: 'otpVerifySms',
    onVerified: () => {
      person.current = { registrationNo: '', dateOfBirth: '' };
      setTyped(NO_PERSON);
      setStep('done');
    },
  });
  const { state } = control;

  function textOf({ key, params }: AccountErrorMessage): string {
    if (unknown) return t(lang, 'contactRequest.error.unknown');
    const pairKey = PAIR_KEYS[key];
    return pairKey === undefined ? at(lang, key, params) : t(lang, pairKey, params);
  }

  const noTries = state.triesLeft <= 0;
  // An error of a call goes away while the next call runs: the error box then mounts again and takes
  // the focus. The expiry shows in the status line (it must not move the focus while typing).
  const callError =
    step === 'done' ||
    control.sending ||
    control.verifying ||
    state.error?.key === 'account.error.otpExpired'
      ? null
      : state.error;
  const wrong =
    step === 'codes' &&
    (callError?.key === 'account.error.otpWrongSms' ||
      callError?.key === 'account.error.otpNoTries');
  const errors: { field?: string; message: string }[] =
    fieldErrors.length > 0
      ? fieldErrors
      : callError === null
        ? []
        : [
            {
              message: textOf(callError),
              // A wrong pair is 1 error for the 2 fields.
              ...(wrong ? { field: 'mobileCode' } : {}),
            },
          ];
  useDocumentTitle([title], errors.length > 0, lang);

  // After a step change the focus goes to the heading of the step.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.getElementById(`contact-request-${step}-h2`)?.focus();
  }, [step]);

  // After new codes the focus goes to the first box (the first send shows the heading of the step).
  useEffect(() => {
    if (state.sendId > 1) document.getElementById('mobileCode')?.focus();
  }, [state.sendId]);

  function handleSend(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (control.sending) return;
    const data = new FormData(event.currentTarget);
    const values = {
      registrationNo: valueOf(data, 'registrationNo'),
      day: valueOf(data, 'dob-day'),
      month: valueOf(data, 'dob-month'),
      year: valueOf(data, 'dob-year'),
    };
    setTyped(values);
    setAttempt((n) => n + 1);
    const number = checkRegistrationNo(values.registrationNo);
    const dob = checkDateOfBirth(values, new Date());
    if (!number.ok || !dob.ok) {
      setFieldErrors([
        ...(number.ok ? [] : [{ field: 'registrationNo' as const, message: t(lang, number.key) }]),
        ...(dob.ok ? [] : [{ field: 'dob-day' as const, message: at(lang, dob.key) }]),
      ]);
      return;
    }
    setFieldErrors([]);
    person.current = { registrationNo: number.value, dateOfBirth: dob.value };
    void control.send().then((sent) => {
      if (sent) setStep('codes');
    });
  }

  function changeDetails(): void {
    control.reset();
    setFieldErrors([]);
    setUnknown(false);
    setStep('person');
  }

  function handleCodes(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (control.verifying || noTries || state.expired) return;
    const data = new FormData(event.currentTarget);
    const mobileCode = valueOf(data, 'mobileCode');
    const emailCode = valueOf(data, 'emailCode');
    setAttempt((n) => n + 1);
    setFieldErrors([
      ...(CODE.test(mobileCode)
        ? []
        : [{ field: 'mobileCode' as const, message: t(lang, 'contactRequest.error.smsCode') }]),
      ...(CODE.test(emailCode)
        ? []
        : [{ field: 'emailCode' as const, message: t(lang, 'contactRequest.error.emailCode') }]),
    ]);
    void control.verify(mobileCode + emailCode);
  }

  async function resend(): Promise<void> {
    setFieldErrors([]);
    setAttempt((n) => n + 1);
    // A send that is not accepted ends the busy state of the resend button.
    if (!(await control.send())) throw new Error('not_sent');
  }

  const errorOf = (field: FieldError['field']): string | undefined =>
    fieldErrors.find((e) => e.field === field)?.message;
  const alertBox = (
    <FormAlert key={`${String(attempt)}:${String(errors.length)}`} lang={lang} errors={errors} />
  );
  const boxesKey = `${String(state.sendId)}:${String(control.clearCount)}`;
  const reason = noTries
    ? t(lang, 'contactRequest.error.noTries')
    : state.expired
      ? t(lang, 'contactRequest.error.expired')
      : null;
  const pairError = wrong && fieldErrors.length === 0 ? 'contact-request-codes-error' : undefined;

  return (
    <AccountFrame head={<PageHeader title={title} />}>
      {step === 'done' ? null : (
        <p>
          <a href={logInHrefFor(lang)}>{t(lang, 'contactRequest.back')}</a>
        </p>
      )}
      <NoScriptNotice lang={lang} />
      {step === 'person' ? (
        <section aria-labelledby="contact-request-person-h2">
          <StepHeading id="contact-request-person-h2">
            {t(lang, 'contactRequest.person.h2')}
          </StepHeading>
          <p>{t(lang, 'contactRequest.person.intro')}</p>
          <p>{t(lang, 'contactRequest.person.wait')}</p>
          {alertBox}
          <form method="post" action={action} noValidate onSubmit={handleSend}>
            <TextField
              id="registrationNo"
              name="registrationNo"
              icon="user"
              lang={lang}
              label={at(lang, 'account.done.number')}
              hint={t(lang, 'contactRequest.field.hint')}
              error={errorOf('registrationNo')}
              autoComplete="username"
              spellCheck={false}
              required
              maxLength={30}
              defaultValue={typed.registrationNo}
            />
            <DateOfBirth
              id="dob"
              name="dob"
              icon
              lang={lang}
              legend={at(lang, 'account.field.dateOfBirth')}
              error={errorOf('dob-day')}
              required
              defaultValue={{ day: typed.day, month: typed.month, year: typed.year }}
            />
            <div className="rb-actions rb-account-actions">
              <Button
                variant="primary"
                type="submit"
                busy={control.sending}
                busyLabel={t(lang, 'contactRequest.sending')}
                disabled={!hydrated}
              >
                {t(lang, 'contactRequest.send')}
              </Button>
            </div>
            {control.solving ? (
              <StatusLine>{at(lang, 'account.status.botCheck')}</StatusLine>
            ) : null}
          </form>
        </section>
      ) : null}
      {step === 'codes' ? (
        <section aria-labelledby="contact-request-codes-h2">
          <StepHeading id="contact-request-codes-h2">
            {t(lang, 'contactRequest.codes.h2')}
          </StepHeading>
          <p>{t(lang, 'contactRequest.codes.sent')}</p>
          {alertBox}
          <form method="post" action={action} noValidate onSubmit={handleCodes}>
            <OtpInput
              key={`sms:${boxesKey}`}
              id="mobileCode"
              name="mobileCode"
              lang={lang}
              legend={t(lang, 'contactRequest.codes.sms')}
              sentTo=""
              hint={t(lang, 'contactRequest.codes.smsHint')}
              error={errorOf('mobileCode')}
              errorId={pairError}
              resend={false}
            />
            {/* The resend button of this field gets 2 new codes. */}
            <OtpInput
              key={`email:${boxesKey}`}
              id="emailCode"
              name="emailCode"
              lang={lang}
              legend={t(lang, 'contactRequest.codes.email')}
              sentTo=""
              hint={t(lang, 'contactRequest.codes.emailHint')}
              error={errorOf('emailCode')}
              errorId={pairError}
              resendAfter={control.waitSeconds}
              resendToken={state.sendId}
              onResend={resend}
            />
            <EmailCodeHint lang={lang} />
            {pairError === undefined ? null : (
              <p id={pairError} className="rb-error-msg">
                <Icon name="alert" />
                {errors[0]?.message}
              </p>
            )}
            <p className="rb-hint">
              {t(lang, 'contactRequest.codes.resendHint')}
              {control.expiresInSeconds === null
                ? null
                : ` ${t(lang, 'contactRequest.codes.valid', {
                    time: formatWait(lang, control.expiresInSeconds) ?? '',
                  })}`}
            </p>
            <StatusLine>
              {control.solving
                ? at(lang, 'account.status.botCheck')
                : state.expired
                  ? t(lang, 'contactRequest.error.expired')
                  : ''}
            </StatusLine>
            <p className="rb-sr" aria-live="polite">
              {control.resendNotice}
            </p>
            {reason === null ? null : (
              <p id="contact-request-reason" hidden>
                {reason}
              </p>
            )}
            <div className="rb-actions rb-account-actions">
              <Button
                variant="primary"
                type="submit"
                busy={control.verifying}
                busyLabel={t(lang, 'contactRequest.codes.busy')}
                disabled={!hydrated}
                inactive={reason !== null}
                {...(reason === null ? {} : { describedBy: 'contact-request-reason' })}
              >
                {t(lang, 'contactRequest.codes.submit')}
              </Button>
              <Button variant="secondary" type="button" onClick={changeDetails}>
                {at(lang, 'account.action.changeDetails')}
              </Button>
            </div>
          </form>
        </section>
      ) : null}
      {step === 'done' ? (
        <section aria-labelledby="contact-request-done-h2">
          <StepHeading id="contact-request-done-h2">
            {t(lang, 'contactRequest.done.h2')}
          </StepHeading>
          <p>{t(lang, 'contactRequest.done.text')}</p>
          <p>
            <a href={languageHref(ACCOUNT_ROUTES.resetPassword, lang)}>
              {at(lang, 'account.reset.password.h2')}
            </a>
          </p>
        </section>
      ) : null}
      {step === 'done' ? null : (
        <HelpLine lang={lang} text={t(lang, 'contactRequest.help')} helpline={helpline} />
      )}
    </AccountFrame>
  );
}
