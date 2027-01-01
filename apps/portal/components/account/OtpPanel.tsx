'use client';
// The code form of the OTP step: OtpInput, the validity text, the 2 live regions and the button
// Verify. The code goes only into the verify call of the host (never into a URL or a storage).
import { Button, OtpInput, type Lang } from '@prb/ui';
import { type ReactElement, type SyntheticEvent, useEffect, useState } from 'react';
import { formatWait } from '../../lib/account-format';
import { useHydrated } from '../../lib/use-hydrated';
import { EmailCodeHint } from './EmailCodeHint';
import { StatusLine } from './FormParts';
import { at } from './messages';
import type { OtpControl } from './useOtp';

const CODE = /^[0-9]{6}$/;

export function OtpPanel(props: {
  lang: Lang;
  control: OtpControl;
  idPrefix: string;
  /** The path of the page. */
  action: string;
  /** The masked recipient; undefined: `hint` shows and no "Sent to". */
  sentTo?: string;
  hint?: string;
  /** The code goes to an e-mail address: the line of EmailCodeHint shows. */
  byEmail?: boolean;
}): ReactElement | null {
  const { lang, control, idPrefix, action, sentTo, hint, byEmail = false } = props;
  const { state } = control;
  const hydrated = useHydrated();
  const boxesKey = `${String(state.sendId)}:${String(control.clearCount)}`;
  // The error "Enter the 6-digit code" belongs to 1 mount of the boxes.
  const [incompleteFor, setIncompleteFor] = useState<string | null>(null);
  const otpId = `${idPrefix}-otp`;
  const reasonId = `${idPrefix}-verify-reason`;

  // After an accepted send and after a wrong code, the focus goes to box 1.
  const active = state.phase === 'sent';
  useEffect(() => {
    if (active) document.getElementById(otpId)?.focus();
  }, [active, boxesKey, otpId]);

  if (!active) return null;

  const noTries = state.triesLeft <= 0;
  const reason = noTries
    ? at(lang, 'account.error.otpNoTries')
    : state.expired
      ? at(lang, 'account.error.otpExpired')
      : null;
  // The expiry shows in the status line, not as the error of the boxes.
  const stateError =
    state.error === null || state.error.key === 'account.error.otpExpired'
      ? undefined
      : at(lang, state.error.key, state.error.params);
  const error = incompleteFor === boxesKey ? at(lang, 'account.otp.incomplete') : stateError;
  const status = control.solving
    ? at(lang, 'account.status.botCheck')
    : state.expired
      ? at(lang, 'account.error.otpExpired')
      : '';

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const code = new FormData(event.currentTarget)
      .getAll('otp')
      .map((value) => (typeof value === 'string' ? value : ''))
      .join('');
    if (!CODE.test(code)) {
      setIncompleteFor(boxesKey);
      document.getElementById(otpId)?.focus();
      return;
    }
    setIncompleteFor(null);
    void control.verify(code);
  }

  async function resend(): Promise<void> {
    // A send that is not accepted ends the busy state of the resend button.
    if (!(await control.send())) throw new Error('not_sent');
  }

  return (
    <form className="rb-otp-form" method="post" action={action} noValidate onSubmit={handleSubmit}>
      <OtpInput
        key={boxesKey}
        id={otpId}
        name="otp"
        lang={lang}
        sentTo={sentTo ?? ''}
        hint={sentTo === undefined ? hint : undefined}
        error={error}
        resendAfter={control.waitSeconds}
        resendToken={state.sendId}
        onResend={resend}
      />
      {control.expiresInSeconds === null ? null : (
        <p className="rb-hint">
          {at(lang, 'account.otp.valid', {
            time: formatWait(lang, control.expiresInSeconds) ?? '',
          })}
        </p>
      )}
      {byEmail ? <EmailCodeHint lang={lang} /> : null}
      <StatusLine id={`${idPrefix}-otp-status`}>{status}</StatusLine>
      <p className="rb-sr" aria-live="polite">
        {control.resendNotice}
      </p>
      {reason === null ? null : (
        <p id={reasonId} hidden>
          {reason}
        </p>
      )}
      {/* R1-152: the row gives the button its space above and below. */}
      <div className="rb-actions rb-otp-actions">
        <Button
          variant="primary"
          type="submit"
          busy={control.verifying}
          busyLabel={at(lang, 'account.action.verifying')}
          disabled={!hydrated}
          inactive={reason !== null}
          {...(reason === null ? {} : { describedBy: reasonId })}
        >
          {at(lang, 'account.action.verify')}
        </Button>
      </div>
    </form>
  );
}
