'use client';
// The registration flow (design §7, ux p02 to p04): step 1 the details and the mobile OTP, step 2
// the email OTP, step 3 the password. The URL stays /sign-up for the 3 steps; each value, each
// verification token and the registration ID are only in the memory of this component (never in a
// URL or a storage). A full page load to /sign-up/done ends the flow.
import {
  ApplicationStepper,
  Button,
  DateOfBirth,
  languageHref,
  PageHeader,
  TextField,
  type Lang,
} from '@prb/ui';
import {
  Fragment,
  type ReactElement,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  completeRegistration,
  requestRegistrationOtp,
  setRegistrationEmail,
  startRegistration,
  verifyRegistrationOtp,
} from '../../lib/account-api.client';
import type { ApiFailure } from '../../lib/account-api.types';
import { ACCOUNT_ROUTES } from '../../lib/account-paths';
import { formatCountdown, maskEmail, maskMobile } from '../../lib/account-format';
import {
  checkDateOfBirth,
  checkEmail,
  checkMobile,
  checkTypedName,
  checkNewPassword,
} from '../../lib/account-rules';
import { withBotCheck } from '../../lib/bot-check.client';
import { useUnmountSignal } from '../../lib/use-unmount-signal';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { AccountFrame } from './AccountFrame';
import { FormAlert, NoScriptNotice, StatusLine, StepHeading } from './FormParts';
import { accountErrorMessage, at } from './messages';
import { OtpPanel } from './OtpPanel';
import { PasswordRule } from './PasswordRule';
import { useDocumentTitle } from './useDocumentTitle';
import { type OtpControl, useOtp } from './useOtp';

type Step = 1 | 2 | 3;
type Field = 'name' | 'dob' | 'mobile' | 'email' | 'password' | 'confirm';

// The order of the fields in the error summary, and the id that each link of the summary names.
const FIELDS: readonly { field: Field; target: string }[] = [
  { field: 'name', target: 'name' },
  { field: 'dob', target: 'dob-day' },
  { field: 'mobile', target: 'mobile' },
  { field: 'email', target: 'email' },
  { field: 'password', target: 'password' },
  { field: 'confirm', target: 'confirm' },
];
const HEADING_ID = 'sign-up-step';
const PASSWORD_RULE_ID = 'password-rule';

interface Details {
  name: string;
  day: string;
  month: string;
  year: string;
  mobile: string;
}

/** The checked values of step 1. The name goes as typed: the server makes the stored form. */
interface Person {
  name: string;
  dateOfBirth: string;
  mobile: string;
}

interface Alert {
  errors: readonly { field?: string; message: string }[];
  links?: readonly { label: string; href: string }[];
  startAgain?: boolean;
}

const EMPTY: Details = { name: '', day: '', month: '', year: '', mobile: '' };

function textOf(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

function codeOf(failure: ApiFailure): string | null {
  return failure.kind === 'code' ? failure.code : null;
}

// The seconds to the time (epoch ms), counted down each second; 0 for no time.
function useSecondsTo(time: number | null): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const read = (): void => {
      setLeft(time === null ? 0 : Math.max(0, Math.ceil((time - Date.now()) / 1000)));
    };
    read();
    if (time === null) return undefined;
    const timer = setInterval(read, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [time]);
  return left;
}

/** The registration flow of /sign-up and /bn/sign-up. */
export function SignUpFlow({
  lang,
  maxTries,
  now = () => new Date(),
}: {
  lang: Lang;
  maxTries: number;
  now?: () => Date;
}): ReactElement {
  const hydrated = useHydrated();
  const sendBusy = useBusy();
  // Aborted when the page goes away: the bot check solver stops (TC-R1-44-35).
  const unmountSignal = useUnmountSignal();
  const completeBusy = useBusy();
  const [step, setStep] = useState<Step>(1);
  const [details, setDetails] = useState<Details>(EMPTY);
  const [detailsKey, setDetailsKey] = useState(0);
  const [locked, setLocked] = useState(false);
  const [emailLocked, setEmailLocked] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [alert, setAlert] = useState<Alert | null>(null);
  const [startSolving, setStartSolving] = useState(false);
  const [passwordKey, setPasswordKey] = useState(0);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);

  // Only in memory: the checked values, the email ID, the ID of the draft.
  const person = useRef<Person | null>(null);
  const email = useRef('');
  const registrationId = useRef<string | null>(null);
  // A complete request had no answer: the account can exist (TC-R1-44-33).
  const completeUnknown = useRef(false);

  const logInHref = languageHref(ACCOUNT_ROUTES.logIn, lang);
  const logInLink = { label: at(lang, 'account.action.logIn'), href: logInHref };

  function focusOn(id: string): void {
    setFocus((current) => ({ id, n: (current?.n ?? 0) + 1 }));
  }

  useEffect(() => {
    if (focus !== null) document.getElementById(focus.id)?.focus();
  }, [focus]);

  function goTo(next: Step): void {
    setStep(next);
    focusOn(HEADING_ID);
  }

  function showAlert(next: Alert): void {
    setFieldErrors({});
    setAlert(next);
  }

  // The draft ended: start again, or log in when a complete request had no answer.
  function draftExpired(): void {
    if (completeUnknown.current) {
      showAlert({
        errors: [{ message: at(lang, 'account.error.registrationMaybeDone') }],
        links: [logInLink],
      });
      return;
    }
    showAlert({
      errors: [{ message: at(lang, 'account.error.registrationExpired') }],
      startAgain: true,
    });
  }

  async function startDraft(verificationToken: string): Promise<void> {
    const current = person.current;
    if (current === null) return;
    // A 428 uses no token (R1-06), so the second call sends the same token.
    const result = await withBotCheck(
      'registration',
      (botCheck) =>
        startRegistration({
          name: current.name,
          dateOfBirth: current.dateOfBirth,
          mobile: current.mobile,
          verificationToken,
          ...(botCheck === undefined ? {} : { botCheck }),
        }),
      setStartSolving,
      unmountSignal(),
    );
    if (result.ok) {
      registrationId.current = result.value.registrationId;
      setAlert(null);
      setFieldErrors({});
      goTo(2);
      return;
    }
    mobileOtp.reset();
    setLocked(false);
    const code = codeOf(result);
    if (code === 'account_exists') {
      showAlert({
        errors: [{ message: at(lang, 'account.error.mobileTaken') }],
        links: [
          logInLink,
          {
            label: at(lang, 'account.action.resetPassword'),
            href: languageHref(ACCOUNT_ROUTES.resetPassword, lang),
          },
        ],
      });
      return;
    }
    const message = accountErrorMessage(lang, 'registrationStart', result);
    showAlert({ errors: [code === 'bad_request' ? { field: 'name', message } : { message }] });
  }

  async function saveEmail(verificationToken: string): Promise<void> {
    const result = await setRegistrationEmail({
      registrationId: registrationId.current ?? '',
      email: email.current,
      verificationToken,
    });
    if (result.ok) {
      setAlert(null);
      setFieldErrors({});
      goTo(3);
      return;
    }
    emailOtp.reset();
    setEmailLocked(false);
    const code = codeOf(result);
    if (code === 'registration_expired') {
      draftExpired();
      return;
    }
    if (code === 'account_exists') {
      showAlert({
        errors: [{ message: at(lang, 'account.error.emailTaken') }],
        links: [logInLink],
      });
      focusOn('email');
      return;
    }
    showAlert({ errors: [{ message: accountErrorMessage(lang, 'registrationEmail', result) }] });
  }

  const mobileOtp = useOtp({
    lang,
    channel: 'sms',
    maxTries,
    send: (onSolving) =>
      withBotCheck(
        'otp_request',
        (botCheck) =>
          requestRegistrationOtp({
            channel: 'sms',
            recipient: person.current?.mobile ?? '',
            ...(botCheck === undefined ? {} : { botCheck }),
          }),
        onSolving,
        unmountSignal(),
      ),
    verify: (code) =>
      verifyRegistrationOtp({ channel: 'sms', recipient: person.current?.mobile ?? '', code }),
    sendContext: 'otpRequest',
    verifyContext: 'otpVerifySms',
    onVerified: startDraft,
  });

  const emailOtp = useOtp({
    lang,
    channel: 'email',
    maxTries,
    send: (onSolving) =>
      withBotCheck(
        'otp_request',
        (botCheck) =>
          requestRegistrationOtp({
            channel: 'email',
            recipient: email.current,
            ...(botCheck === undefined ? {} : { botCheck }),
          }),
        onSolving,
        unmountSignal(),
      ),
    verify: (code) => verifyRegistrationOtp({ channel: 'email', recipient: email.current, code }),
    sendContext: 'otpRequest',
    verifyContext: 'otpVerifyEmail',
    onVerified: saveEmail,
  });

  const control: OtpControl = step === 2 ? emailOtp : mobileOtp;
  // A first send that was limited shows no code boxes: the send button shows the wait.
  const idle = control.state.phase === 'idle';
  const waitLeft = useSecondsTo(idle ? control.state.resendAt : null);
  const idleError =
    idle && control.state.error !== null
      ? at(lang, control.state.error.key, control.state.error.params)
      : null;

  function startOtp(otp: OtpControl, lock: (value: boolean) => void): void {
    sendBusy.run(async () => {
      if (await otp.send()) lock(true);
    });
  }

  // The wait of a refused first send belongs to its recipient: another valid value ends the wait and
  // its message (R1-122). C checks each new send.
  function recipientTyped(
    otp: OtpControl,
    typed: ReturnType<typeof checkMobile>,
    refused: string | undefined,
  ): void {
    if (otp.state.phase !== 'idle' || otp.state.resendAt === null) return;
    if (typed.ok && typed.value !== refused) otp.reset();
  }

  function submitDetails(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (locked || sendBusy.busy || waitLeft > 0) return;
    const data = new FormData(event.currentTarget);
    const typed: Details = {
      name: textOf(data, 'name'),
      day: textOf(data, 'dob-day'),
      month: textOf(data, 'dob-month'),
      year: textOf(data, 'dob-year'),
      mobile: textOf(data, 'mobile'),
    };
    setDetails(typed);
    const name = checkTypedName(typed.name, lang);
    const dob = checkDateOfBirth({ day: typed.day, month: typed.month, year: typed.year }, now());
    const mobile = checkMobile(typed.mobile);
    const errors: Partial<Record<Field, string>> = {};
    if (!name.ok) errors.name = at(lang, name.key);
    if (!dob.ok) errors.dob = at(lang, dob.key);
    if (!mobile.ok) errors.mobile = at(lang, mobile.key);
    setAlert(null);
    setFieldErrors(errors);
    if (!name.ok || !dob.ok || !mobile.ok) return;
    person.current = { name: typed.name, dateOfBirth: dob.value, mobile: mobile.value };
    startOtp(mobileOtp, setLocked);
  }

  function submitEmail(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (emailLocked || sendBusy.busy || waitLeft > 0) return;
    const checked = checkEmail(textOf(new FormData(event.currentTarget), 'email'));
    setAlert(null);
    if (!checked.ok) {
      setFieldErrors({ email: at(lang, checked.key) });
      return;
    }
    setFieldErrors({});
    email.current = checked.value;
    startOtp(emailOtp, setEmailLocked);
  }

  function submitPassword(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const current = person.current;
    if (current === null || completeBusy.busy) return;
    const data = new FormData(event.currentTarget);
    const checked = checkNewPassword(textOf(data, 'password'), textOf(data, 'confirm'), current);
    if (!checked.ok) {
      setAlert(null);
      setFieldErrors({ [checked.field]: at(lang, checked.key) });
      return;
    }
    completeBusy.run(async () => {
      const result = await completeRegistration({
        registrationId: registrationId.current ?? '',
        password: checked.value,
      });
      if (result.ok) {
        // A full page load: the memory with the password and the IDs is gone, and the layout
        // reads the new session.
        window.location.assign(languageHref(ACCOUNT_ROUTES.signUpDone, lang));
        return;
      }
      if (result.kind === 'unavailable') completeUnknown.current = true;
      const code = codeOf(result);
      if (
        code === 'password_too_short' ||
        code === 'password_too_long' ||
        code === 'password_personal_data'
      ) {
        setAlert(null);
        setFieldErrors({ password: accountErrorMessage(lang, 'registrationComplete', result) });
        setPasswordKey((n) => n + 1);
        return;
      }
      if (code === 'registration_expired') {
        draftExpired();
        return;
      }
      if (code === 'account_exists') {
        showAlert({
          errors: [{ message: at(lang, 'account.error.accountTakenNow') }],
          links: [logInLink],
          startAgain: true,
        });
        return;
      }
      if (code === 'registration_incomplete') {
        emailOtp.reset();
        setEmailLocked(false);
        showAlert({ errors: [{ message: at(lang, 'account.error.registrationIncomplete') }] });
        goTo(2);
        return;
      }
      showAlert({
        errors: [{ message: accountErrorMessage(lang, 'registrationComplete', result) }],
      });
    });
  }

  // Step 1 again with the typed values; no code, no token and no registration ID.
  function startAgain(): void {
    person.current = null;
    email.current = '';
    registrationId.current = null;
    completeUnknown.current = false;
    mobileOtp.reset();
    emailOtp.reset();
    setLocked(false);
    setEmailLocked(false);
    setAlert(null);
    setFieldErrors({});
    setDetailsKey((n) => n + 1);
    goTo(1);
  }

  function changeDetails(): void {
    control.reset();
    setAlert(null);
    if (step === 1) setLocked(false);
    else setEmailLocked(false);
  }

  const stepNames = [
    at(lang, 'account.signUp.step1'),
    at(lang, 'account.signUp.step2'),
    at(lang, 'account.signUp.step3'),
  ];
  const summary = FIELDS.flatMap(({ field, target }) => {
    const message = fieldErrors[field];
    return message === undefined ? [] : [{ field: target, message }];
  });
  const alertErrors =
    alert?.errors ?? (idleError === null || step === 3 ? [] : [{ message: idleError }]);
  const hasErrors = summary.length > 0 || alertErrors.length > 0;
  useDocumentTitle([stepNames[step - 1] ?? '', at(lang, 'account.signUp.title')], hasErrors);

  const action = languageHref(ACCOUNT_ROUTES.signUp, lang);
  const solving = startSolving || (idle && control.solving);

  function sendButton(): ReactElement {
    return (
      <Button
        variant="primary"
        type="submit"
        busy={sendBusy.busy}
        busyLabel={at(lang, 'account.action.sendingOtp')}
        disabled={!hydrated}
        inactive={waitLeft > 0}
      >
        {waitLeft > 0
          ? at(lang, 'account.action.sendOtpIn', { time: formatCountdown(lang, waitLeft) })
          : at(lang, 'account.action.sendOtp')}
      </Button>
    );
  }

  function changeButton(): ReactElement {
    return (
      <Button variant="secondary" onClick={changeDetails}>
        {at(lang, 'account.action.changeDetails')}
      </Button>
    );
  }

  function stepParts(heading: string, intro: string): ReactElement {
    return (
      <>
        <StepHeading id={HEADING_ID}>{heading}</StepHeading>
        <p>{intro}</p>
        <FormAlert
          lang={lang}
          errors={summary.length > 0 ? summary : alertErrors}
          links={alert?.links ?? []}
        />
        {alert?.startAgain === true ? (
          <Button variant="secondary" onClick={startAgain}>
            {at(lang, 'account.action.startAgain')}
          </Button>
        ) : null}
        {solving || idle ? (
          <StatusLine>{solving ? at(lang, 'account.status.botCheck') : ''}</StatusLine>
        ) : null}
      </>
    );
  }

  return (
    <AccountFrame head={<PageHeader title={at(lang, 'account.signUp.h1')} />}>
      <p>
        {at(lang, 'account.signUp.lead')} <a href={logInHref}>{at(lang, 'account.action.logIn')}</a>
      </p>
      <ApplicationStepper
        label={at(lang, 'account.signUp.steps')}
        steps={stepNames}
        current={step}
        lang={lang}
      />
      <NoScriptNotice lang={lang} />
      {step === 1 ? (
        <section aria-labelledby={HEADING_ID}>
          {stepParts(
            at(lang, 'account.signUp.details.h2'),
            at(lang, 'account.signUp.details.intro'),
          )}
          <form
            key={detailsKey}
            method="post"
            action={action}
            noValidate
            onSubmit={submitDetails}
            onChange={(event) => {
              const typed = checkMobile(textOf(new FormData(event.currentTarget), 'mobile'));
              recipientTyped(mobileOtp, typed, person.current?.mobile);
            }}
          >
            <TextField
              id="name"
              name="name"
              icon="user"
              lang={lang}
              label={at(lang, 'account.field.name')}
              hint={at(lang, 'account.field.name.hint')}
              error={fieldErrors.name}
              autoComplete="name"
              spellCheck={false}
              required
              maxLength={400}
              defaultValue={details.name}
              readOnly={locked || sendBusy.busy}
            />
            <DateOfBirth
              id="dob"
              name="dob"
              icon
              lang={lang}
              legend={at(lang, 'account.field.dateOfBirth')}
              error={fieldErrors.dob}
              required
              defaultValue={{ day: details.day, month: details.month, year: details.year }}
              readOnly={locked || sendBusy.busy}
            />
            <TextField
              id="mobile"
              name="mobile"
              icon="phone"
              lang={lang}
              label={at(lang, 'account.field.mobile')}
              hint={at(lang, 'account.field.mobile.hint')}
              error={fieldErrors.mobile}
              prefix="+91"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              required
              maxLength={20}
              defaultValue={details.mobile}
              readOnly={locked || sendBusy.busy}
            />
            {locked ? changeButton() : sendButton()}
          </form>
          <OtpPanel
            lang={lang}
            control={mobileOtp}
            idPrefix="mobile"
            action={action}
            sentTo={maskMobile(person.current?.mobile ?? '')}
          />
        </section>
      ) : null}
      {step === 2 ? (
        <section aria-labelledby={HEADING_ID}>
          {stepParts(at(lang, 'account.signUp.email.h2'), at(lang, 'account.signUp.email.intro'))}
          <form
            method="post"
            action={action}
            noValidate
            onSubmit={submitEmail}
            onChange={(event) => {
              const typed = checkEmail(textOf(new FormData(event.currentTarget), 'email'));
              recipientTyped(emailOtp, typed, email.current);
            }}
          >
            <TextField
              id="email"
              name="email"
              icon="mail"
              lang={lang}
              label={at(lang, 'account.field.email')}
              hint={at(lang, 'account.field.email.hint')}
              error={fieldErrors.email}
              type="email"
              autoComplete="email"
              spellCheck={false}
              required
              maxLength={320}
              readOnly={emailLocked || sendBusy.busy}
            />
            {emailLocked ? changeButton() : sendButton()}
          </form>
          <OtpPanel
            lang={lang}
            control={emailOtp}
            idPrefix="email"
            action={action}
            sentTo={maskEmail(email.current)}
            byEmail
          />
        </section>
      ) : null}
      {step === 3 ? (
        <section aria-labelledby={HEADING_ID}>
          {stepParts(
            at(lang, 'account.signUp.password.h2'),
            at(lang, 'account.signUp.password.intro'),
          )}
          <form method="post" action={action} noValidate onSubmit={submitPassword}>
            <Fragment key={passwordKey}>
              <TextField
                id="password"
                name="password"
                lang={lang}
                label={at(lang, 'account.field.password')}
                hint={at(lang, 'account.password.rules')}
                error={fieldErrors.password}
                type="password"
                icon="key"
                showPassword
                autoComplete="new-password"
                required
                maxLength={512}
                describedBy={PASSWORD_RULE_ID}
              />
              <PasswordRule lang={lang} inputId="password" ruleId={PASSWORD_RULE_ID} />
              <TextField
                id="confirm"
                name="confirm"
                lang={lang}
                label={at(lang, 'account.field.confirm')}
                error={fieldErrors.confirm}
                type="password"
                icon="key"
                showPassword
                autoComplete="new-password"
                required
                maxLength={512}
              />
            </Fragment>
            <Button
              variant="primary"
              type="submit"
              busy={completeBusy.busy}
              busyLabel={at(lang, 'account.signUp.creating')}
              disabled={!hydrated}
            >
              {at(lang, 'account.signUp.create')}
            </Button>
          </form>
        </section>
      ) : null}
    </AccountFrame>
  );
}
