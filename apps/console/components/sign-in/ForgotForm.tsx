'use client';
// The form of /sign-in/forgot (R1-45): the e-mail address of the staff account. The browser calls
// POST /admin/v1/password-reset/otp on the same origin. The answer is the same for each address,
// so the page always goes on to the code page. The e-mail stays in the memory of the flow only.
import { Button, ErrorSummary, TextField } from '@prb/ui';
import { useRouter } from 'next/navigation';
import type { ReactElement, SyntheticEvent } from 'react';
import { requestPasswordReset } from '../../lib/admin-api.client';
import { resetMessage, TEXT } from '../../lib/messages';
import { validateForgot } from '../../lib/reset-forms';
import { useResetFlow } from './ResetFlow';
import { fieldText, useFormErrors } from './useFormErrors';

export const RESET_CODE_PATH = '/sign-in/forgot/code';

export function ForgotForm(): ReactElement {
  const router = useRouter();
  const flow = useResetFlow();
  const errors = useFormErrors();

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = fieldText(new FormData(event.currentTarget), 'email');
    errors.run(async () => {
      errors.clear();
      const checked = validateForgot(text);
      if ('errors' in checked) {
        errors.show(checked.errors);
        errors.setBusy(false);
        return;
      }
      const result = await requestPasswordReset(checked.email);
      if (result.status === 'ok') {
        flow.setEmail(checked.email);
        // The busy state stays: the page changes.
        router.push(RESET_CODE_PATH);
        return;
      }
      errors.show([{ field: 'email', message: resetMessage(result) }], []);
      errors.setBusy(false);
    });
  };

  return (
    <form method="post" noValidate onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={errors.summary} />
      <TextField
        id="email"
        name="email"
        label="E-mail address"
        type="email"
        autoComplete="username"
        required
        defaultValue={flow.email}
        error={errors.errorOf('email')}
      />
      <Button variant="primary" type="submit" busy={errors.busy}>
        {TEXT.resetSendCode}
      </Button>
    </form>
  );
}
