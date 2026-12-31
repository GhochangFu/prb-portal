'use client';
// The form of /sign-in/forgot/code (R1-45): the code of the e-mail and the new password. The
// browser calls POST /admin/v1/password-reset/verify (the code gives a verification token), then
// POST /admin/v1/password-reset/complete. The token stays in the memory of the flow: after a
// password error the next submit sends only the complete. The answer gives no session: the page
// goes to /sign-in, and the sign-in asks the password and the code of the authenticator app. No
// code or password is kept in a field after a code error.
import { Button, ErrorSummary, PageStrip, TextField } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, type ReactElement, type SyntheticEvent } from 'react';
import { completePasswordReset, verifyPasswordReset } from '../../lib/admin-api.client';
import { resetMessage, TEXT, type CallFailure } from '../../lib/messages';
import { validateResetCode } from '../../lib/reset-forms';
import { useResetFlow } from './ResetFlow';
import { emptyFields, fieldText, useFormErrors } from './useFormErrors';

export const FORGOT_PATH = '/sign-in/forgot';
export const RESET_DONE_PATH = '/sign-in?notice=password-reset';
const PASSWORD_FIELDS = ['password', 'confirm'] as const;

export function ResetCodeForm(): ReactElement | null {
  const router = useRouter();
  const flow = useResetFlow();
  const form = useRef<HTMLFormElement>(null);
  const errors = useFormErrors();
  const email = flow.email;

  // No e-mail in memory (a reload, a new tab, a direct link): start again.
  useEffect(() => {
    if (email === undefined) router.replace(FORGOT_PATH);
  }, [email, router]);

  if (email === undefined) return null;

  // A refused call: the code error empties the code and the passwords; the end of the token
  // removes the token; a password error keeps the token and the code.
  const fail = (result: CallFailure): void => {
    const code = result.status === 'error' ? result.code : undefined;
    if (code === 'otp_invalid') {
      emptyFields(form.current, ['code', ...PASSWORD_FIELDS]);
      errors.show([{ field: 'code', message: resetMessage(result) }]);
    } else if (code === 'verification_invalid') {
      flow.setToken(undefined);
      emptyFields(form.current, ['code', ...PASSWORD_FIELDS]);
      errors.show([{ field: 'code', message: resetMessage(result) }], []);
    } else {
      emptyFields(form.current, PASSWORD_FIELDS);
      const field = code !== undefined && code.startsWith('password_') ? 'password' : 'code';
      errors.show(
        [{ field, message: resetMessage(result) }],
        field === 'password' ? undefined : [],
      );
    }
    errors.setBusy(false);
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      const checked = validateResetCode({
        code: fieldText(data, 'code'),
        password: fieldText(data, 'password'),
        confirm: fieldText(data, 'confirm'),
      });
      if ('errors' in checked) {
        emptyFields(form.current, PASSWORD_FIELDS);
        errors.show(checked.errors);
        errors.setBusy(false);
        return;
      }
      let token = flow.token;
      if (token === undefined) {
        const verified = await verifyPasswordReset(email, checked.code);
        if (verified.status !== 'ok') {
          fail(verified);
          return;
        }
        token = verified.value.verificationToken;
        flow.setToken(token);
      }
      const done = await completePasswordReset(email, token, checked.password);
      if (done.status === 'ok') {
        // A full load: the memory of the flow (the e-mail and the token) ends here.
        window.location.assign(RESET_DONE_PATH);
        return;
      }
      fail(done);
    });
  };

  return (
    <>
      <PageStrip icon="shield" title={TEXT.resetCodeTitle} lead={TEXT.resetCodeSent} />
      <form ref={form} method="post" noValidate onSubmit={onSubmit}>
        <ErrorSummary key={errors.attempt} errors={errors.summary} />
        <TextField
          id="code"
          name="code"
          label="Code"
          hint="The 6-digit code from the e-mail."
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          width="sm"
          required
          error={errors.errorOf('code')}
        />
        <TextField
          id="password"
          name="password"
          label="New password"
          hint="12 characters or more. Do not use your name or your e-mail address."
          type="password"
          autoComplete="new-password"
          required
          error={errors.errorOf('password')}
        />
        <TextField
          id="confirm"
          name="confirm"
          label="Repeat the new password"
          type="password"
          autoComplete="new-password"
          required
          error={errors.errorOf('confirm')}
        />
        <Button variant="primary" type="submit" busy={errors.busy}>
          {TEXT.resetChange}
        </Button>
      </form>
    </>
  );
}
