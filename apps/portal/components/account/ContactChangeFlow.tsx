'use client';
// The change of the mobile number or the email ID (ux p22, spec §7): the new value, a code to the
// current value (step 1 of 2), a code to the new value (step 2 of 2), then the change. The 2
// verification tokens are only in memory, and step 2 is not in the page before step 1 is verified.
import { Button, languageHref, PORTAL_ROUTES, TextField, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { NO_APPLICATIONS, type ProfileApplications } from '../profile/applications';
import { ChangeNotice } from '../profile/ChangeNotice';
import { formatMobile } from '../profile/format';
import { SavedText } from '../profile/SavedText';
import { changeContact, requestContactOtp, verifyContactOtp } from '../../lib/account-api.client';
import { maskEmail, maskMobile } from '../../lib/account-format';
import { ACCOUNT_ROUTES, logInHrefFor } from '../../lib/account-paths';
import { checkEmail, checkMobile } from '../../lib/account-rules';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { FormAlert, NoScriptNotice, StatusLine, StepHeading } from './FormParts';
import { accountErrorKey, at, type AccountErrorMessage, type AccountMessageKey } from './messages';
import { OtpPanel } from './OtpPanel';
import { useDocumentTitle } from './useDocumentTitle';
import { useOtp, type OtpControl } from './useOtp';

type Channel = 'sms' | 'email';
type Step = 'value' | 'old' | 'new' | 'confirm' | 'done';

interface ChannelTexts {
  title: AccountMessageKey;
  current: AccountMessageKey;
  newLabel: AccountMessageKey;
  step1: AccountMessageKey;
  step2: AccountMessageKey;
  same: AccountMessageKey;
  done: AccountMessageKey;
}

const TEXTS: Readonly<Record<Channel, ChannelTexts>> = {
  sms: {
    title: 'account.contact.changeMobile',
    current: 'account.contact.currentMobile',
    newLabel: 'account.contact.newMobile',
    step1: 'account.contact.step1Mobile',
    step2: 'account.contact.step2Mobile',
    same: 'account.error.contactMobileSame',
    done: 'account.contact.doneMobile',
  },
  email: {
    title: 'account.contact.changeEmail',
    current: 'account.contact.currentEmail',
    newLabel: 'account.contact.newEmail',
    step1: 'account.contact.step1Email',
    step2: 'account.contact.step2Email',
    same: 'account.error.contactEmailSame',
    done: 'account.contact.doneEmail',
  },
};

const FIELD_ID = 'new-value';
const HEADING_ID: Readonly<Record<'old' | 'new' | 'confirm', string>> = {
  old: 'contact-step-old',
  new: 'contact-step-new',
  confirm: 'contact-confirm',
};

// The path of the page (no query): the action of each form and the return path of the log-in.
function contactPath(channel: Channel): string {
  return channel === 'sms' ? ACCOUNT_ROUTES.changeMobile : ACCOUNT_ROUTES.changeEmail;
}

function mask(channel: Channel, value: string): string {
  return channel === 'sms' ? maskMobile(value) : maskEmail(value);
}

// The Send OTP button of a step and the error of a send that was not accepted. After an accepted
// send the OTP panel shows (with its own resend button).
function SendStep(props: {
  lang: Lang;
  control: OtpControl;
  hydrated: boolean;
  idPrefix: string;
  action: string;
  sentTo: string;
  byEmail: boolean;
}): ReactElement {
  const { lang, control, hydrated, idPrefix, action, sentTo, byEmail } = props;
  const { state } = control;
  if (state.phase === 'sent') {
    return (
      <OtpPanel
        lang={lang}
        control={control}
        idPrefix={idPrefix}
        action={action}
        sentTo={sentTo}
        byEmail={byEmail}
      />
    );
  }
  return (
    <>
      <FormAlert
        lang={lang}
        errors={
          state.error === null ? [] : [{ message: at(lang, state.error.key, state.error.params) }]
        }
      />
      <StatusLine id={`${idPrefix}-send-status`}>
        {control.solving ? at(lang, 'account.status.botCheck') : ''}
      </StatusLine>
      <p>
        <Button
          variant="primary"
          type="button"
          busy={control.sending}
          busyLabel={at(lang, 'account.action.sendingOtp')}
          disabled={!hydrated}
          onClick={() => {
            void control.send();
          }}
        >
          {at(lang, 'account.action.sendOtp')}
        </Button>
      </p>
    </>
  );
}

export function ContactChangeFlow(props: {
  lang: Lang;
  channel: Channel;
  /** The mobile number (10 digits) or the email ID of the account. */
  current: string;
  maxTries: number;
  /** R1-147: the candidate's own applications. null: the list did not load. */
  applications?: ProfileApplications | null;
}): ReactElement {
  const { lang, channel, current, maxTries, applications = NO_APPLICATIONS } = props;
  const texts = TEXTS[channel];
  const action = languageHref(contactPath(channel), lang);
  const router = useRouter();
  const hydrated = useHydrated();
  const change = useBusy();
  const [step, setStep] = useState<Step>('value');
  const [newValue, setNewValue] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<AccountErrorMessage | null>(null);
  // +1 for each return to the first step: the field mounts again and is empty.
  const [fieldKey, setFieldKey] = useState(0);
  // The 2 verification tokens: in memory only.
  const tokens = useRef<{ old: string | null; new: string | null }>({ old: null, new: null });

  const toLogIn = (): void => {
    window.location.assign(logInHrefFor(lang, { returnTo: action, notice: 'session-ended' }));
  };

  const oldOtp = useOtp({
    lang,
    channel,
    maxTries,
    send: () => requestContactOtp({ channel, target: 'old', newValue }),
    verify: (code) => verifyContactOtp({ channel, target: 'old', newValue, code }),
    sendContext: 'contactOtp',
    verifyContext: channel === 'sms' ? 'contactVerifySms' : 'contactVerifyEmail',
    onVerified: (token) => {
      tokens.current.old = token;
      setStep('new');
    },
    onUnauthorized: toLogIn,
  });

  const newOtp = useOtp({
    lang,
    channel,
    maxTries,
    send: () =>
      requestContactOtp({
        channel,
        target: 'new',
        newValue,
        oldToken: tokens.current.old ?? '',
      }),
    verify: (code) => verifyContactOtp({ channel, target: 'new', newValue, code }),
    sendContext: 'contactOtp',
    verifyContext: channel === 'sms' ? 'contactVerifySms' : 'contactVerifyEmail',
    onVerified: (token) => {
      tokens.current.new = token;
      setStep('confirm');
    },
    onUnauthorized: toLogIn,
    // The token of step 1 lives 600 s (or the current value changed): back to the first step.
    onVerificationInvalid: (message) => {
      restart(message);
      router.refresh();
    },
  });

  // After a step change the focus goes to the heading of the step (the field for the first step).
  // The end shows a status line, which is announced.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (step === 'done') return;
    document.getElementById(step === 'value' ? FIELD_ID : HEADING_ID[step])?.focus();
  }, [step, fieldKey]);

  const hasErrors = fieldError !== null || formError !== null;
  useDocumentTitle([at(lang, texts.title)], hasErrors);

  // Back to the first step with an empty field: the tokens and the codes are dropped.
  function restart(error: AccountErrorMessage | null): void {
    tokens.current = { old: null, new: null };
    oldOtp.reset();
    newOtp.reset();
    setNewValue('');
    setFieldError(null);
    setFormError(error);
    setFieldKey((n) => n + 1);
    setStep('value');
  }

  function handleValue(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const typed = new FormData(event.currentTarget).get('newValue');
    const checked = (channel === 'sms' ? checkMobile : checkEmail)(
      typeof typed === 'string' ? typed : '',
    );
    setFormError(null);
    if (!checked.ok) {
      setFieldError(at(lang, checked.key));
      return;
    }
    const currentNormal = (channel === 'sms' ? checkMobile : checkEmail)(current);
    if (currentNormal.ok && currentNormal.value === checked.value) {
      setFieldError(at(lang, texts.same));
      return;
    }
    setFieldError(null);
    tokens.current = { old: null, new: null };
    oldOtp.reset();
    newOtp.reset();
    setNewValue(checked.value);
    setStep('old');
  }

  function handleChange(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const oldToken = tokens.current.old;
    const newToken = tokens.current.new;
    if (oldToken === null || newToken === null) return;
    change.run(async () => {
      setFormError(null);
      const result = await changeContact({ channel, newValue, oldToken, newToken });
      if (result.ok) {
        tokens.current = { old: null, new: null };
        setStep('done');
        // The header and the profile of the server read the account again.
        router.refresh();
        return;
      }
      if (result.kind === 'code' && result.code === 'unauthorized') {
        toLogIn();
        return;
      }
      const context = channel === 'sms' ? 'contactChangeSms' : 'contactChangeEmail';
      const message = accountErrorKey(lang, context, result);
      if (result.kind === 'code' && result.code === 'account_exists') {
        restart(message);
        return;
      }
      if (result.kind === 'code' && result.code === 'verification_invalid') {
        restart(message);
        router.refresh();
        return;
      }
      // A server error or a time-out: the server may have saved the change before. A retry with the
      // used tokens would get a wrong error, so back to the first step with the value read again.
      if (result.kind === 'unavailable') {
        restart({ key: 'account.error.contactChangeUnknown' });
        router.refresh();
        return;
      }
      setFormError(message);
    });
  }

  // After the change the new value is the current value (the server data can come later).
  const shown = step === 'done' ? newValue : current;
  const currentText = channel === 'sms' ? formatMobile(shown) : shown;
  const formAlert = (
    <FormAlert
      lang={lang}
      errors={
        fieldError !== null
          ? [{ field: FIELD_ID, message: fieldError }]
          : formError === null
            ? []
            : [{ message: at(lang, formError.key, formError.params) }]
      }
    />
  );

  let body: ReactNode;
  if (step === 'value') {
    body = (
      <form method="post" action={action} noValidate onSubmit={handleValue}>
        <TextField
          key={fieldKey}
          id={FIELD_ID}
          name="newValue"
          icon={channel === 'sms' ? 'phone' : 'mail'}
          lang={lang}
          label={at(lang, texts.newLabel)}
          required
          error={fieldError ?? undefined}
          {...(channel === 'sms'
            ? {
                prefix: '+91',
                type: 'tel' as const,
                inputMode: 'numeric' as const,
                autoComplete: 'tel-national',
                width: 'sm' as const,
              }
            : { type: 'email' as const, autoComplete: 'email', spellCheck: false })}
        />
        <div className="rb-contact-change">
          <ChangeNotice lang={lang} applications={applications} />
        </div>
        <Button variant="primary" type="submit" disabled={!hydrated}>
          {at(lang, 'account.action.continue')}
        </Button>
      </form>
    );
  } else if (step === 'old' || step === 'new') {
    const control = step === 'old' ? oldOtp : newOtp;
    body = (
      <>
        <StepHeading id={HEADING_ID[step]}>
          {at(lang, step === 'old' ? texts.step1 : texts.step2)}
        </StepHeading>
        <SendStep
          key={step}
          lang={lang}
          control={control}
          hydrated={hydrated}
          idPrefix={`contact-${step}`}
          byEmail={channel === 'email'}
          action={action}
          sentTo={mask(channel, step === 'old' ? current : newValue)}
        />
      </>
    );
  } else if (step === 'confirm') {
    body = (
      <form method="post" action={action} noValidate onSubmit={handleChange}>
        <StepHeading id={HEADING_ID.confirm}>{at(lang, 'account.contact.confirm.h2')}</StepHeading>
        <p>{at(lang, 'account.contact.confirm.text')}</p>
        <Button
          variant="primary"
          type="submit"
          busy={change.busy}
          busyLabel={at(lang, 'account.contact.busy')}
          disabled={!hydrated}
        >
          {at(lang, texts.title)}
        </Button>
      </form>
    );
  } else {
    body = (
      <>
        <StatusLine>
          <SavedText lang={lang} text={at(lang, texts.done)} applications={applications} />
        </StatusLine>
        <p>
          <a href={languageHref(PORTAL_ROUTES.profile, lang)}>{at(lang, 'account.contact.back')}</a>
        </p>
      </>
    );
  }

  return (
    <>
      <NoScriptNotice lang={lang} />
      <p className="rb-hint">{at(lang, 'account.contact.intro')}</p>
      <p>
        {at(lang, texts.current)}: <strong>{currentText}</strong>
      </p>
      {step === 'value' || step === 'done' ? null : (
        <p>
          {at(lang, texts.newLabel)}:{' '}
          <strong>{channel === 'sms' ? formatMobile(newValue) : newValue}</strong>
        </p>
      )}
      {step === 'old' || step === 'new' ? null : formAlert}
      {body}
    </>
  );
}
