'use client';
// The form of /sign-in: the e-mail address and the password (step 1 of R1-07). The browser calls
// POST /admin/v1/session on the same origin; the answer sets the pending cookie. The password is
// sent as typed and is never kept after an error.
import { Button, ErrorSummary, TextField } from '@prb/ui';
import { useRef, type ReactElement, type SyntheticEvent } from 'react';
import { signIn } from '../../lib/admin-api.client';
import { validateSignIn } from '../../lib/forms';
import { signInMessage, TEXT } from '../../lib/messages';
import { emptyFields, fieldText, useFormErrors } from './useFormErrors';

/** The message of a refused step 1 (no account enumeration: 400 and 401 give the same text). */
export function signInErrorText(
  http: number,
  code: string | undefined,
  retryAfterSeconds: number | undefined,
): string {
  if (http === 400) return TEXT.credentials;
  if (http >= 500) return TEXT.unavailableSignIn;
  return signInMessage(http, code, retryAfterSeconds);
}

export function SignInForm({ returnTo }: { returnTo: string }): ReactElement {
  const form = useRef<HTMLFormElement>(null);
  const errors = useFormErrors();

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      const checked = validateSignIn({
        email: fieldText(data, 'email'),
        password: fieldText(data, 'password'),
      });
      if (!checked.ok) {
        errors.show(checked.errors);
        errors.setBusy(false);
        return;
      }
      const result = await signIn(checked.body);
      if (result.status === 'ok') {
        const step = result.value.next === 'totp' ? 'code' : 'set-up';
        window.location.assign(`/sign-in/${step}?returnTo=${encodeURIComponent(returnTo)}`);
        return;
      }
      const message =
        result.status === 'failed'
          ? TEXT.unavailableSignIn
          : signInErrorText(result.http, result.code, result.retryAfterSeconds);
      emptyFields(form.current, ['password']);
      errors.show([{ field: 'email', message }], []);
      errors.setBusy(false);
    });
  };

  return (
    <form ref={form} method="post" noValidate onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={errors.summary} />
      <TextField
        id="email"
        name="email"
        label="E-mail address"
        type="email"
        autoComplete="username"
        required
        error={errors.errorOf('email')}
      />
      <TextField
        id="password"
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        error={errors.errorOf('password')}
      />
      <Button variant="primary" type="submit" busy={errors.busy}>
        Sign in
      </Button>
    </form>
  );
}
