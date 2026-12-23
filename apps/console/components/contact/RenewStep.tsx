'use client';
// The code step before a contact change action (R1-105): the session has no code of the
// authenticator app of the last 5 minutes. The form is next to the form of the action, so the
// entries of that form stay. A wrong code is an error of the field: the session goes on. A code is
// never kept after an error.
import { Button, ErrorSummary, Notice, TextField } from '@prb/ui';
import { useEffect, useRef, type ReactElement, type SyntheticEvent } from 'react';
import { postContact } from '../../lib/admin-api.client';
import { contactErrorOf, FIELD } from '../../lib/contact-view';
import { normalizeCode } from '../../lib/forms';
import { CONTACT_TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';
import { emptyFields, fieldText, useFormErrors } from '../sign-in/useFormErrors';

export function RenewStep({
  url,
  token,
  page,
  onRenewed,
}: {
  /** The renew route of the candidate or of the request. */
  url: string;
  token: string;
  /** The page of the form: the return path after an ended session. */
  page: string;
  onRenewed: () => void;
}): ReactElement {
  const form = useRef<HTMLFormElement>(null);
  const errors = useFormErrors();
  useEffect(() => {
    document.getElementById(FIELD.code)?.focus();
  }, []);

  const fail = (message: string): void => {
    emptyFields(form.current, ['code']);
    errors.show([{ field: FIELD.code, message }]);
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
      const outcome = await postContact(url, { token, code: checked.code });
      if (outcome.kind === 'renewed') onRenewed();
      else if (outcome.kind === 'ended') window.location.assign(endedPath(page));
      else if (outcome.kind === 'error') fail(contactErrorOf(outcome).message);
      else fail(CONTACT_TEXT.forbidden);
    });
  };

  return (
    <section aria-labelledby="contact-renew-heading">
      <h2 id="contact-renew-heading">{CONTACT_TEXT.renewHeading}</h2>
      <p>{CONTACT_TEXT.renewLead}</p>
      <form
        ref={form}
        method="post"
        action={url}
        className="rb-form"
        noValidate
        onSubmit={onSubmit}
      >
        <ErrorSummary key={errors.attempt} errors={errors.summary} />
        <TextField
          id={FIELD.code}
          name="code"
          label={CONTACT_TEXT.code}
          hint={CONTACT_TEXT.codeHint}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          width="sm"
          required
          error={errors.errorOf(FIELD.code)}
        />
        <div className="rb-actions">
          <Button variant="primary" type="submit" busy={errors.busy} inactive={errors.busy}>
            {CONTACT_TEXT.checkCode}
          </Button>
        </div>
      </form>
    </section>
  );
}

/** The message after a right code: it takes the focus, and the person sends the action again. */
export function RenewedNotice({ text }: { text: string }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <div role="status" tabIndex={-1} ref={box}>
      <Notice tone="success">{text}</Notice>
    </div>
  );
}
