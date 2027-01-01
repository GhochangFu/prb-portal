'use client';
// The search form of /messages (R1-114) and its results, in the pattern of the contact finder: 1
// POST with a JSON body, so the search text is never in a URL. The results are only in the state of
// this component. After each answer the heading "Results" takes the focus.
import { Button, ErrorSummary, Notice, SelectField, TextField } from '@prb/ui';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { postMessageSearch, type MessageSearchCall } from '../../lib/admin-api.client';
import { MESSAGES_TEXT } from '../../lib/message-text';
import {
  FIELD_KIND,
  FIELD_VALUE,
  MESSAGE_KINDS,
  MESSAGES_PATH,
  validateMessageSearch,
} from '../../lib/message-view';
import { endedPath } from '../../lib/session-ended';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';
import { MessageResults } from './MessageResults';

const ROUTE = `${MESSAGES_PATH}/search`;
const FORM_ID = 'message-search-heading';
const RESULTS_ID = 'message-results';

type Shown = Exclude<MessageSearchCall, { status: 'ended' }>;

function Outcome({ shown }: { shown: Shown }): ReactElement {
  if (shown.status === 'ok') return <MessageResults answer={shown.value} />;
  const requestId = shown.status === 'failed' ? shown.requestId : undefined;
  return (
    <Notice tone="danger" announce>
      <p>{shown.status === 'failed' ? MESSAGES_TEXT.failed : MESSAGES_TEXT.forbidden}</p>
      {requestId === undefined ? null : <p>{MESSAGES_TEXT.requestId(requestId)}</p>}
    </Notice>
  );
}

export function MessageSearch({ token }: { token: string }): ReactElement {
  const errors = useFormErrors();
  const [hydrated, setHydrated] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (shown !== null) heading.current?.focus();
  }, [shown]);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      const checked = validateMessageSearch({
        kind: fieldText(data, 'kind'),
        value: fieldText(data, 'value'),
      });
      if (!checked.ok) {
        setShown(null);
        errors.show(checked.errors);
        errors.setBusy(false);
        return;
      }
      const outcome = await postMessageSearch({ ...checked.body, token });
      if (outcome.status === 'ended') {
        window.location.assign(endedPath(MESSAGES_PATH));
        return;
      }
      setShown(outcome);
      errors.setBusy(false);
    });
  };

  return (
    <>
      <section aria-labelledby={FORM_ID} className="rb-console-filter">
        <h2 id={FORM_ID}>{MESSAGES_TEXT.searchHeading}</h2>
        <p>{MESSAGES_TEXT.limits}</p>
        <ErrorSummary key={errors.attempt} errors={errors.summary} />
        <form
          role="search"
          className="rb-console-filters rb-console-cols-3"
          aria-labelledby={FORM_ID}
          method="post"
          action={ROUTE}
          noValidate
          onSubmit={onSubmit}
        >
          <SelectField
            id={FIELD_KIND}
            name="kind"
            label={MESSAGES_TEXT.kindLabel}
            required
            options={MESSAGE_KINDS.map((kind) => ({
              value: kind,
              label: MESSAGES_TEXT.kindOptions[kind],
            }))}
            error={errors.errorOf(FIELD_KIND)}
          />
          <TextField
            id={FIELD_VALUE}
            name="value"
            label={MESSAGES_TEXT.valueLabel}
            required
            autoComplete="off"
            spellCheck={false}
            error={errors.errorOf(FIELD_VALUE)}
          />
          <div className="rb-actions">
            <Button
              variant="primary"
              type="submit"
              disabled={!hydrated}
              busy={errors.busy}
              inactive={errors.busy}
            >
              {MESSAGES_TEXT.searchButton}
            </Button>
          </div>
        </form>
      </section>
      {shown === null ? null : (
        <section aria-labelledby={RESULTS_ID}>
          <h2 id={RESULTS_ID} tabIndex={-1} ref={heading}>
            {MESSAGES_TEXT.resultsHeading}
          </h2>
          <Outcome shown={shown} />
        </section>
      )}
    </>
  );
}
