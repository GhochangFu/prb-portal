'use client';
// The form that starts a configuration draft (R1-108): a plain POST to the act route with the hidden
// source and form token, so that it works with no JavaScript. The admin group checks the drive code;
// its refusal comes back as a code of a closed list. The form is sent 1 time only.
import { ErrorSummary, TextField } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { SubmitOnceButton, useSubmitOnce } from '../drives/SubmitOnceButton';

const FIELD = 'driveCode';

export function StartForm({
  token,
  drive,
  version,
  error,
}: {
  token: string;
  /** The source version. */
  drive: string;
  version: string;
  /** The sentence of the refusal. */
  error: string | undefined;
}): ReactElement {
  const once = useSubmitOnce();
  return (
    // In a box, not a direct child of <main>: the form then has the width of the other forms.
    <div>
      <form
        method="post"
        action="/drives/config-drafts/act"
        className="rb-form"
        noValidate
        onSubmit={once.guard}
      >
        <ErrorSummary errors={error === undefined ? [] : [{ field: FIELD, message: error }]} />
        <input type="hidden" name="action" value="start" />
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="drive" value={drive} />
        <input type="hidden" name="version" value={version} />
        <TextField
          id={FIELD}
          name={FIELD}
          label={DRAFT_TEXT.driveCode}
          hint={DRAFT_TEXT.startHint}
          error={error}
          defaultValue={drive}
          autoComplete="off"
          spellCheck={false}
          required
        />
        <div className="rb-actions">
          <SubmitOnceButton
            label={DRAFT_TEXT.startButton}
            variant="primary"
            submitted={once.submitted}
          />
        </div>
      </form>
    </div>
  );
}
