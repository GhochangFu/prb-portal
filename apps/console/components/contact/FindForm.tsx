'use client';
// The search form of /contact-changes (R1-105, ruling R1) and its results, in the pattern of the
// helpdesk search (R1-25): 1 POST with a JSON body to the find route, so the search text is never
// in a URL. After each answer the heading "Results" takes the focus.
import { Button, EmptyState, ErrorSummary, Icon, Notice, SelectField, TextField } from '@prb/ui';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { postContact } from '../../lib/admin-api.client';
import {
  FIELD,
  FIND_KINDS,
  FIND_PATH,
  validateFind,
  type ContactOutcome,
  type FindItemView,
} from '../../lib/contact-view';
import { CONTACT_TEXT, HELPDESK_TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';
import '../helpdesk/search-form.css';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';
import { FindTable } from './FindTable';

const ROUTE = `${FIND_PATH}/find`;
const RESULTS_ID = 'contact-find-results';

function Results({ outcome }: { outcome: ContactOutcome }): ReactElement {
  if (outcome.kind !== 'found') {
    const requestId = outcome.kind === 'error' ? outcome.requestId : undefined;
    return (
      <Notice tone="danger" announce>
        <p>{outcome.kind === 'error' ? HELPDESK_TEXT.searchFailed : CONTACT_TEXT.forbidden}</p>
        {requestId === undefined ? null : <p>{CONTACT_TEXT.requestId(requestId)}</p>}
      </Notice>
    );
  }
  const items: readonly FindItemView[] = outcome.items;
  return (
    <>
      {outcome.more ? (
        <Notice tone="info" announce>
          {HELPDESK_TEXT.more}
        </Notice>
      ) : null}
      {items.length === 0 ? (
        <EmptyState title={HELPDESK_TEXT.emptyTitle} body={HELPDESK_TEXT.emptyBody} />
      ) : (
        <FindTable items={items} />
      )}
    </>
  );
}

export function FindForm({ token }: { token: string }): ReactElement {
  const errors = useFormErrors();
  const [hydrated, setHydrated] = useState(false);
  const [shown, setShown] = useState<ContactOutcome | null>(null);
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
      const checked = validateFind({
        kind: fieldText(data, 'kind'),
        value: fieldText(data, 'value'),
        dateOfBirth: fieldText(data, 'dateOfBirth'),
      });
      if (!checked.ok) {
        setShown(null);
        errors.show(checked.errors);
        errors.setBusy(false);
        return;
      }
      const outcome = await postContact(ROUTE, { ...checked.body, token });
      if (outcome.kind === 'ended') {
        window.location.assign(endedPath(FIND_PATH));
        return;
      }
      setShown(outcome);
      errors.setBusy(false);
    });
  };

  const dobError = errors.errorOf(FIELD.findDob);
  return (
    <>
      <section aria-labelledby="contact-find-heading" className="rb-console-filter">
        <h2 id="contact-find-heading">{CONTACT_TEXT.searchHeading}</h2>
        <ErrorSummary key={errors.attempt} errors={errors.summary} />
        <form
          role="search"
          className="rb-console-filters rb-console-cols-search"
          aria-labelledby="contact-find-heading"
          method="post"
          action={ROUTE}
          noValidate
          onSubmit={onSubmit}
        >
          <SelectField
            id={FIELD.findKind}
            name="kind"
            label={HELPDESK_TEXT.kindLabel}
            required
            options={FIND_KINDS.map((kind) => ({
              value: kind,
              label: HELPDESK_TEXT.kindOptions[kind],
            }))}
            error={errors.errorOf(FIELD.findKind)}
          />
          <TextField
            id={FIELD.findValue}
            name="value"
            label={HELPDESK_TEXT.valueLabel}
            required
            autoComplete="off"
            spellCheck={false}
            error={errors.errorOf(FIELD.findValue)}
          />
          {/* TextField of @prb/ui has no type date: the classes of the design system fields. */}
          <div className={dobError === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
            <label className="rb-label" htmlFor={FIELD.findDob}>
              {HELPDESK_TEXT.dobLabel}
            </label>
            <input
              className="rb-input helpdesk-date"
              id={FIELD.findDob}
              name="dateOfBirth"
              type="date"
              autoComplete="off"
              aria-invalid={dobError === undefined ? undefined : 'true'}
              aria-describedby={dobError === undefined ? undefined : `${FIELD.findDob}-error`}
            />
            {dobError === undefined ? null : (
              <p className="rb-error-msg" id={`${FIELD.findDob}-error`}>
                <Icon name="alert" />
                {dobError}
              </p>
            )}
          </div>
          <div className="rb-actions">
            <Button
              variant="primary"
              type="submit"
              disabled={!hydrated}
              busy={errors.busy}
              inactive={errors.busy}
            >
              {HELPDESK_TEXT.searchButton}
            </Button>
          </div>
        </form>
      </section>
      {shown === null ? null : (
        <section aria-labelledby={RESULTS_ID}>
          <h2 id={RESULTS_ID} tabIndex={-1} ref={heading}>
            {CONTACT_TEXT.resultsHeading}
          </h2>
          <Results outcome={shown} />
        </section>
      )}
    </>
  );
}
