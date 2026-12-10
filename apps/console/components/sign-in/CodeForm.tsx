'use client';
// The form of /sign-in/code: the 6-digit code of the authenticator app, or a recovery code after
// "Use a recovery code" (step 2 of R1-07). The browser calls POST /admin/v1/session/second-factor
// on the same origin; the answer sets the session cookie. A code is never kept after an error.
import { Button, ErrorSummary, TextField } from '@prb/ui';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { loadMe, secondFactor } from '../../lib/admin-api.client';
import { normalizeCode } from '../../lib/forms';
import { signInMessage, TEXT } from '../../lib/messages';
import { firstPath } from '../../lib/navigation';
import { emptyFields, fieldText, useFormErrors } from './useFormErrors';

const ENTER_RECOVERY_CODE = 'Enter a recovery code';
export const PENDING_ENDED_PATH = '/sign-in?notice=pending-ended';

/** After a success (or a step that another page of the browser completed): the first page. */
export async function goOn(returnTo: string): Promise<boolean> {
  const me = await loadMe();
  if (me.status !== 'ok') return false;
  window.location.assign(firstPath(me.value, returnTo));
  return true;
}

export function CodeForm({ returnTo }: { returnTo: string }): ReactElement {
  const form = useRef<HTMLFormElement>(null);
  const [recovery, setRecovery] = useState(false);
  const errors = useFormErrors();

  // The page is the second step of the sign-in: the focus starts on the code field (TC-R1-24-76).
  useEffect(() => {
    document.getElementById('code')?.focus();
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
      let body: { code: string } | { recoveryCode: string };
      if (recovery) {
        const recoveryCode = text.trim();
        if (recoveryCode === '') {
          fail(ENTER_RECOVERY_CODE);
          return;
        }
        body = { recoveryCode };
      } else {
        const checked = normalizeCode(text);
        if (!checked.ok) {
          fail(checked.message);
          return;
        }
        body = { code: checked.code };
      }
      const result = await secondFactor(body);
      if (result.status === 'ok') {
        if (!(await goOn(returnTo))) window.location.assign('/');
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
        // The pending state ended, or another page of this browser completed the step.
        if (!(await goOn(returnTo))) window.location.assign(PENDING_ENDED_PATH);
        return;
      }
      fail(
        result.http >= 500
          ? TEXT.unavailableSignIn
          : signInMessage(result.http, result.code, result.retryAfterSeconds),
      );
    });
  };

  const switchMode = (): void => {
    errors.clear();
    setRecovery((value) => !value);
  };

  return (
    <form ref={form} method="post" noValidate onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={errors.summary} />
      {recovery ? (
        <TextField
          key="recovery"
          id="code"
          name="code"
          label="Recovery code"
          hint="A recovery code has 12 characters, for example XXXX-XXXX-XXXX."
          autoComplete="off"
          required
          error={errors.errorOf('code')}
        />
      ) : (
        <TextField
          key="code"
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
      )}
      <div className="rb-actions">
        <Button variant="primary" type="submit" busy={errors.busy}>
          Continue
        </Button>
        <Button variant="tertiary" onClick={switchMode}>
          {recovery ? 'Use the code from the app' : 'Use a recovery code'}
        </Button>
      </div>
    </form>
  );
}
