'use client';
// The send of a draft (R1-108, decision R12): 1 plain form with the reason and the code of the
// second factor. The code can be empty: the admin group decides if the last one is new enough, and
// the act route then asks for a new one and keeps the reason. With JavaScript the form only checks
// the reason first.
import { Button, ErrorSummary, TextField } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { ReasonField } from '../contact/ReasonField';
import { useReasonForm } from './useReasonForm';

const REASON = 'send-reason';

export function SendForm({
  url,
  token,
  revision,
  reasonMissing,
}: {
  /** The act route of the draft. */
  url: string;
  token: string;
  revision: number;
  reasonMissing: boolean;
}): ReactElement {
  const form = useReasonForm(REASON, reasonMissing);
  return (
    <form
      method="post"
      action={url}
      className="rb-form"
      autoComplete="off"
      noValidate
      onSubmit={form.onSubmit}
    >
      <ErrorSummary key={form.attempt} errors={form.errors} />
      <input type="hidden" name="action" value="send" />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="revision" value={String(revision)} />
      <ReasonField
        id={REASON}
        label={DRAFT_TEXT.reason}
        hint={DRAFT_TEXT.sendReasonHint}
        error={form.errorOf(REASON)}
      />
      <TextField
        id="send-code"
        name="code"
        label={DRAFT_TEXT.code}
        hint={DRAFT_TEXT.codeHint}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        width="sm"
      />
      <div className="rb-actions">
        <Button type="submit" variant="primary" inactive={form.submitted}>
          {DRAFT_TEXT.sendHeading}
        </Button>
      </div>
    </form>
  );
}
