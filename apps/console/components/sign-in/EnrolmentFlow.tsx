'use client';
// The TOTP enrolment of the first sign-in (/sign-in/set-up, R1-07): the secret and its QR code,
// the first code, then the 10 recovery codes. The secret and the codes come from the admin group
// to this page only: they are in React state, never in a URL, a cookie or the storage of the
// browser, and the QR code is made in the browser (planner decision D5).
import { Button, ErrorSummary, Notice, PageStrip, TextField } from '@prb/ui';
import QRCode from 'qrcode';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { startEnrolment, verifyEnrolment } from '../../lib/admin-api.client';
import { normalizeCode } from '../../lib/forms';
import { signInMessage, TEXT } from '../../lib/messages';
import { goOn, PENDING_ENDED_PATH } from './CodeForm';
import { emptyFields, fieldText, useFormErrors } from './useFormErrors';

export const RECOVERY_CODES_PATH = '/sign-in/recovery-codes';
const QR_ALT = 'QR code for your authenticator app';
const RECOVERY_TITLE = 'Recovery codes – WBPRB Admin Console';

type Phase =
  | { kind: 'loading' }
  | { kind: 'refused'; message: string }
  | { kind: 'secret'; secret: string; qr: string | undefined }
  | { kind: 'codes'; codes: readonly string[] }
  | { kind: 'left' };

/** The secret in groups of 4 characters. */
export function groupSecret(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? []).join(' ');
}

function SignInAgain({ message }: { message: string }): ReactElement {
  return (
    <>
      <Notice tone="warning">{message}</Notice>
      <p>
        <a href="/sign-in">Sign in again</a>
      </p>
    </>
  );
}

export function EnrolmentFlow({ returnTo }: { returnTo: string }): ReactElement {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const started = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const errors = useFormErrors();

  useEffect(() => {
    // 1 call only, also when React mounts the component 2 times.
    if (started.current) return;
    started.current = true;
    void startEnrolment().then(async (result) => {
      if (result.status === 'ok') {
        const { secret, otpauthUri } = result.value;
        const qr = await QRCode.toDataURL(otpauthUri, { margin: 2, width: 220 }).catch(
          () => undefined,
        );
        setPhase({ kind: 'secret', secret, qr });
        return;
      }
      if (result.status === 'error' && result.http === 401) {
        window.location.assign(PENDING_ENDED_PATH);
        return;
      }
      setPhase({
        kind: 'refused',
        message:
          result.status === 'error' && result.code === 'enrolment_started'
            ? TEXT.enrolmentStarted
            : TEXT.unavailableSignIn,
      });
    });
  }, []);

  // A page that comes back from the cache of the browser loads again: no code stays in it.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent): void => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  const fail = (message: string): void => {
    emptyFields(form.current, ['code']);
    errors.show([{ field: 'code', message }]);
    errors.setBusy(false);
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = fieldText(new FormData(event.currentTarget), 'code');
    errors.run(async () => {
      errors.clear();
      const checked = normalizeCode(text);
      if (!checked.ok) {
        fail(checked.message);
        return;
      }
      const result = await verifyEnrolment(checked.code);
      if (result.status === 'ok') {
        errors.setBusy(false);
        setPhase({ kind: 'codes', codes: result.value.recoveryCodes });
        window.history.pushState(null, '', RECOVERY_CODES_PATH);
        document.title = RECOVERY_TITLE;
        return;
      }
      if (result.status === 'failed') {
        fail(TEXT.unavailableSignIn);
        return;
      }
      if (result.http === 401 && result.code === 'second_factor_invalid') {
        fail(TEXT.code);
        return;
      }
      if (result.http === 401) {
        window.location.assign(PENDING_ENDED_PATH);
        return;
      }
      fail(
        result.http >= 500
          ? TEXT.unavailableSignIn
          : signInMessage(result.http, result.code, result.retryAfterSeconds),
      );
    });
  };

  const saved = (): void => {
    errors.run(async () => {
      // The codes leave the page before the next page opens.
      flushSync(() => {
        setPhase({ kind: 'left' });
      });
      if (!(await goOn(returnTo))) window.location.assign('/');
    });
  };

  if (phase.kind === 'codes' || phase.kind === 'left') {
    return (
      <>
        <PageStrip
          icon="shield"
          title="Save your recovery codes"
          lead="Use a recovery code when you cannot use the authenticator app. Each code works 1 time."
        />
        <Notice tone="warning">{`${TEXT.codesOnce}. Save them now in a safe place.`}</Notice>
        {phase.kind === 'codes' ? (
          <ol id="recovery-codes">
            {phase.codes.map((code) => (
              <li key={code}>
                <code>{code}</code>
              </li>
            ))}
          </ol>
        ) : null}
        <Button variant="primary" busy={errors.busy || phase.kind === 'left'} onClick={saved}>
          I have saved the codes
        </Button>
      </>
    );
  }

  return (
    <>
      <PageStrip
        icon="shield"
        title="Set up the authenticator app"
        lead="Your account needs a code from an authenticator app at each sign-in."
      />
      {phase.kind === 'loading' ? <p role="status">Loading the set-up…</p> : null}
      {phase.kind === 'refused' ? <SignInAgain message={phase.message} /> : null}
      {phase.kind === 'secret' ? (
        <>
          <ol>
            <li>
              <p>Scan the QR code with the authenticator app.</p>
              {phase.qr === undefined ? null : (
                // A data: URL that the browser made: no request, no secret in a URL.
                <img src={phase.qr} alt={QR_ALT} width={220} height={220} />
              )}
            </li>
            <li>
              <p>Or type this key in the app:</p>
              <p>
                <code id="totp-secret">{groupSecret(phase.secret)}</code>
              </p>
            </li>
            <li>
              <p>Type the 6-digit code that the app shows.</p>
            </li>
          </ol>
          <form ref={form} method="post" noValidate onSubmit={onSubmit}>
            <ErrorSummary key={errors.attempt} errors={errors.summary} />
            <TextField
              id="code"
              name="code"
              label="Code"
              hint="The 6-digit code from your authenticator app."
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              width="sm"
              required
              error={errors.errorOf('code')}
            />
            <Button variant="primary" type="submit" busy={errors.busy}>
              Continue
            </Button>
          </form>
        </>
      ) : null}
    </>
  );
}
