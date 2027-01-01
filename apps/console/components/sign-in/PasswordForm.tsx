'use client';
// The password change of /account/password (R1-07 PUT /admin/v1/me/password): forced after the
// first sign-in, and open to each signed-in staff member. The admin group checks the rules of the
// new password. No password is kept after an error.
import { Button, ErrorSummary, TextField } from '@prb/ui';
import { useRef, type ReactElement, type SyntheticEvent } from 'react';
import { changePassword } from '../../lib/admin-api.client';
import { validatePasswordChange } from '../../lib/forms';
import { passwordMessage, tooManyTriesMessage } from '../../lib/messages';
import { goOn } from './CodeForm';
import { emptyFields, fieldText, useFormErrors } from './useFormErrors';

const FIELDS = ['current', 'next', 'repeat'] as const;

export function PasswordForm({ returnTo }: { returnTo: string }): ReactElement {
  const form = useRef<HTMLFormElement>(null);
  const errors = useFormErrors();

  const fail = (field: (typeof FIELDS)[number], message: string): void => {
    emptyFields(form.current, FIELDS);
    errors.show([{ field, message }]);
    errors.setBusy(false);
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      const checked = validatePasswordChange({
        current: fieldText(data, 'current'),
        next: fieldText(data, 'next'),
        repeat: fieldText(data, 'repeat'),
      });
      if (!checked.ok) {
        emptyFields(form.current, FIELDS);
        errors.show(checked.errors);
        errors.setBusy(false);
        return;
      }
      const result = await changePassword(checked.body);
      if (result.status === 'ok') {
        if (!(await goOn(returnTo))) window.location.assign('/');
        return;
      }
      if (result.status === 'error' && result.http === 401) {
        // The session ended: the proxy sends the page to /sign-in.
        window.location.reload();
        return;
      }
      if (result.status === 'error' && result.http === 429) {
        fail('current', tooManyTriesMessage(result.retryAfterSeconds));
        return;
      }
      const code = result.status === 'error' ? (result.code ?? '') : '';
      fail(code === 'current_password_wrong' ? 'current' : 'next', passwordMessage(code));
    });
  };

  return (
    <form ref={form} method="post" className="rb-form" noValidate onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={errors.summary} />
      <TextField
        id="current"
        name="current"
        label="Current password"
        type="password"
        autoComplete="current-password"
        required
        error={errors.errorOf('current')}
      />
      <TextField
        id="next"
        name="next"
        label="New password"
        hint="12 characters or more. Do not use your name or your e-mail address."
        type="password"
        autoComplete="new-password"
        required
        error={errors.errorOf('next')}
      />
      <TextField
        id="repeat"
        name="repeat"
        label="Repeat the new password"
        type="password"
        autoComplete="new-password"
        required
        error={errors.errorOf('repeat')}
      />
      <Button variant="primary" type="submit" busy={errors.busy}>
        Change password
      </Button>
    </form>
  );
}
