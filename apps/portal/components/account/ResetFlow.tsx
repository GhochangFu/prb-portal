'use client';
// The password reset screen (R1-44 Task 9, ux p22): a code step (the log-in text, the date of birth
// (R1-159) and the OTP to the mobile number of the account) and a password step. The screen is the same with and without
// an account (Review Focus 5): it never shows a recipient. The log-in text, the date, the token
// and the passwords are only in the memory of this component (never in a URL or a storage).
import { Button, DateOfBirth, languageHref, PageHeader, TextField, type Lang } from '@prb/ui';
import { type ReactElement, type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { completeReset, requestResetOtp, verifyResetOtp } from '../../lib/account-api.client';
import { checkDateOfBirth, checkLogin, checkNewPassword } from '../../lib/account-rules';
import { ACCOUNT_ROUTES, logInHrefFor } from '../../lib/account-paths';
import { helpdeskContact } from '../../lib/helpdesk-contact';
import { withBotCheck } from '../../lib/bot-check.client';
import { useUnmountSignal } from '../../lib/use-unmount-signal';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { AccountFrame } from './AccountFrame';
import { FormAlert, HelpLine, NoScriptNotice, StatusLine, StepHeading } from './FormParts';
import { accountErrorMessage, at, type AccountMessageKey } from './messages';
import { OtpPanel } from './OtpPanel';
import { PasswordRule } from './PasswordRule';
import { useDocumentTitle } from './useDocumentTitle';
import { useOtp } from './useOtp';

type Step = 'code' | 'password' | 'done';
type PasswordField = 'password' | 'confirm';

const PASSWORD_RULE_ID = 'password-rule';

interface FieldError<F extends string> {
  field: F;
  message: string;
}

const PASSWORD_CODES: Readonly<Record<string, AccountMessageKey>> = {
  password_too_short: 'account.error.passwordTooShort',
  password_too_long: 'account.error.passwordTooLong',
  password_personal_data: 'account.error.passwordPersonalData',
  password_same: 'account.error.passwordSame',
};

function valueOf(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value : '';
}

export function ResetFlow(props: { lang: Lang; maxTries: number; helpline: string }): ReactElement {
  const { lang, maxTries, helpline } = props;
  const hydrated = useHydrated();
  const action = languageHref(ACCOUNT_ROUTES.resetPassword, lang);
  const [step, setStep] = useState<Step>('code');
  // The log-in text as typed: the 3 calls send the same text.
  const [login, setLogin] = useState('');
  const loginRef = useRef('');
  // The date of birth as typed, and as YYYY-MM-DD for the verify and the complete.
  const [birthDate, setBirthDate] = useState({ day: '', month: '', year: '' });
  const birthDateRef = useRef('');
  const tokenRef = useRef<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [dobError, setDobError] = useState<string | null>(null);
  // An error of a call with no field (for example the end of the token).
  const [alert, setAlert] = useState<string | null>(null);
  const [passwordErrors, setPasswordErrors] = useState<FieldError<PasswordField>[]>([]);
  // +1 after a refused password: the 2 password fields mount again and are empty.
  const [passwordMount, setPasswordMount] = useState(0);
  const submit = useBusy();
  // Aborted when the page goes away: the bot check solver stops (TC-R1-44-35).
  const unmountSignal = useUnmountSignal();

  const control = useOtp({
    lang,
    channel: 'sms',
    maxTries,
    send: (onSolving) =>
      withBotCheck(
        'otp_request',
        (botCheck) =>
          requestResetOtp({ login: loginRef.current, ...(botCheck ? { botCheck } : {}) }),
        onSolving,
        unmountSignal(),
      ),
    verify: (code) =>
      verifyResetOtp({ login: loginRef.current, dateOfBirth: birthDateRef.current, code }),
    sendContext: 'resetOtp',
    verifyContext: 'resetVerify',
    onVerified: (token) => {
      tokenRef.current = token;
      setAlert(null);
      setPasswordErrors([]);
      setStep('password');
    },
    // Another date of birth, or no account: the code is used up.
    onVerificationInvalid: ({ key, params }) => {
      control.reset();
      setAlert(at(lang, key, params));
    },
  });

  const sent = control.state.phase === 'sent';
  // A send that failed (a limit, an error of the server) shows above the field.
  const sendError =
    !sent && control.state.error !== null
      ? at(lang, control.state.error.key, control.state.error.params)
      : null;
  const hasErrors =
    loginError !== null ||
    dobError !== null ||
    alert !== null ||
    sendError !== null ||
    passwordErrors.length > 0 ||
    (sent && control.state.error !== null);
  useDocumentTitle([at(lang, 'account.reset.title')], hasErrors);

  // After a step change the focus goes to the heading of the step.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.getElementById(`reset-${step}-h2`)?.focus();
  }, [step]);

  function handleSend(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (sent || control.sending) return;
    const typed = valueOf(event.currentTarget, 'login');
    const parts = {
      day: valueOf(event.currentTarget, 'dob-day'),
      month: valueOf(event.currentTarget, 'dob-month'),
      year: valueOf(event.currentTarget, 'dob-year'),
    };
    setLogin(typed);
    setBirthDate(parts);
    setAlert(null);
    const checked = checkLogin(typed);
    const date = checkDateOfBirth(parts, new Date());
    setLoginError(checked.ok ? null : at(lang, checked.key));
    setDobError(date.ok ? null : at(lang, date.key));
    if (!checked.ok || !date.ok) return;
    loginRef.current = checked.value;
    birthDateRef.current = date.value;
    void control.send();
  }

  function changeLogin(): void {
    control.reset();
    setAlert(null);
  }

  function handleReset(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const password = valueOf(event.currentTarget, 'password');
    const confirm = valueOf(event.currentTarget, 'confirm');
    const checked = checkNewPassword(password, confirm);
    if (!checked.ok) {
      setPasswordErrors([{ field: checked.field, message: at(lang, checked.key) }]);
      return;
    }
    const token = tokenRef.current;
    if (token === null) return;
    submit.run(async () => {
      setAlert(null);
      const result = await completeReset({
        login: loginRef.current,
        dateOfBirth: birthDateRef.current,
        verificationToken: token,
        newPassword: checked.value,
      });
      if (result.ok) {
        tokenRef.current = null;
        setPasswordErrors([]);
        setStep('done');
        return;
      }
      const passwordKey = result.kind === 'code' ? PASSWORD_CODES[result.code] : undefined;
      if (passwordKey !== undefined) {
        // The token stays: a password that a rule refuses does not use it (R1-06).
        setPasswordErrors([{ field: 'password', message: at(lang, passwordKey) }]);
        setPasswordMount((n) => n + 1);
        return;
      }
      if (result.kind === 'code' && result.code === 'verification_invalid') {
        tokenRef.current = null;
        setPasswordErrors([]);
        control.reset();
        setAlert(accountErrorMessage(lang, 'resetComplete', result));
        setStep('code');
        return;
      }
      setPasswordErrors([]);
      setAlert(accountErrorMessage(lang, 'resetComplete', result));
    });
  }

  const errorOf = (field: PasswordField): string | undefined =>
    passwordErrors.find((e) => e.field === field)?.message;

  return (
    <AccountFrame head={<PageHeader title={at(lang, 'account.reset.title')} />}>
      {step === 'done' ? null : (
        <p>
          {at(lang, 'account.reset.remembered')}{' '}
          <a href={logInHrefFor(lang)}>{at(lang, 'account.action.logIn')}</a>
        </p>
      )}
      <NoScriptNotice lang={lang} />
      {step === 'code' ? (
        <section aria-labelledby="reset-code-h2">
          <StepHeading id="reset-code-h2">{at(lang, 'account.reset.verify.h2')}</StepHeading>
          <p>{at(lang, 'account.reset.verify.intro')}</p>
          <FormAlert
            lang={lang}
            errors={[
              ...(loginError === null ? [] : [{ field: 'login', message: loginError }]),
              ...(dobError === null ? [] : [{ field: 'dob-day', message: dobError }]),
              ...(alert === null ? [] : [{ message: alert }]),
              ...(sendError === null ? [] : [{ message: sendError }]),
            ]}
          />
          <form method="post" action={action} noValidate onSubmit={handleSend}>
            <TextField
              id="login"
              name="login"
              icon="user"
              lang={lang}
              label={at(lang, 'account.field.login')}
              hint={at(lang, 'account.logIn.hint')}
              error={loginError ?? undefined}
              autoComplete="username"
              spellCheck={false}
              required
              maxLength={30}
              defaultValue={login}
              readOnly={sent}
            />
            <DateOfBirth
              id="dob"
              name="dob"
              icon
              lang={lang}
              legend={at(lang, 'account.field.dateOfBirth')}
              hint={at(lang, 'account.reset.dateOfBirth.hint')}
              error={dobError ?? undefined}
              required
              defaultValue={birthDate}
              readOnly={sent}
            />
            {sent ? (
              <Button variant="secondary" type="button" onClick={changeLogin}>
                {at(lang, 'account.action.changeDetails')}
              </Button>
            ) : (
              <Button
                variant="primary"
                type="submit"
                busy={control.sending}
                busyLabel={at(lang, 'account.action.sendingOtp')}
                disabled={!hydrated}
              >
                {at(lang, 'account.action.sendOtp')}
              </Button>
            )}
            {!sent && control.solving ? (
              <StatusLine>{at(lang, 'account.status.botCheck')}</StatusLine>
            ) : null}
          </form>
          <OtpPanel
            lang={lang}
            control={control}
            idPrefix="reset"
            action={action}
            hint={at(lang, 'account.reset.sent')}
          />
          {/* After each send, with and without an account: C never says that a limit is reached. */}
          {sent ? (
            <p className="rb-hint">
              {at(lang, 'account.reset.noCode', { contact: helpdeskContact() })}
            </p>
          ) : null}
        </section>
      ) : null}
      {step === 'password' ? (
        <section aria-labelledby="reset-password-h2">
          <StepHeading id="reset-password-h2">{at(lang, 'account.reset.password.h2')}</StepHeading>
          <FormAlert
            lang={lang}
            errors={[...passwordErrors, ...(alert === null ? [] : [{ message: alert }])]}
          />
          <form key={passwordMount} method="post" action={action} noValidate onSubmit={handleReset}>
            <TextField
              id="password"
              name="password"
              lang={lang}
              type="password"
              icon="key"
              showPassword
              label={at(lang, 'account.field.newPassword')}
              hint={at(lang, 'account.password.rules')}
              error={errorOf('password')}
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
              type="password"
              icon="key"
              showPassword
              label={at(lang, 'account.field.confirmNew')}
              error={errorOf('confirm')}
              autoComplete="new-password"
              required
              maxLength={512}
            />
            <p>{at(lang, 'account.reset.note')}</p>
            <Button
              variant="primary"
              type="submit"
              busy={submit.busy}
              busyLabel={at(lang, 'account.reset.busy')}
              disabled={!hydrated}
            >
              {at(lang, 'account.reset.submit')}
            </Button>
          </form>
        </section>
      ) : null}
      {step === 'done' ? (
        <section aria-labelledby="reset-done-h2">
          <StatusLine id="reset-done-h2">{at(lang, 'account.reset.done')}</StatusLine>
          <p>
            <a href={logInHrefFor(lang)}>{at(lang, 'account.action.logIn')}</a>
          </p>
        </section>
      ) : null}
      <HelpLine lang={lang} text={at(lang, 'account.reset.help')} helpline={helpline} />
    </AccountFrame>
  );
}
