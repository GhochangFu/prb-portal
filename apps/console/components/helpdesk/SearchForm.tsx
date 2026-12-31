'use client';
// The search form of /helpdesk (R1-25, planner decision P11) and the results under it. The form
// checks the values with validateSearch (the ErrorSummary, the title prefix "Error: ", the error
// under each field; no request), then sends 1 POST to /helpdesk/search with the JSON body and the
// form token (postHelpdeskSearch). The search text is never in a URL: the page stays on /helpdesk
// and the results are in the state of the component. A second activation while a search runs does nothing (run()
// of useFormErrors), and the button has aria-disabled="true" until the answer comes. The button is
// disabled until the page is hydrated, so the browser never sends the form by itself. After each
// answer the heading "Results" takes the focus. Each value is a React text child.
import { Button, EmptyState, ErrorSummary, Icon, Notice, SelectField, TextField } from '@prb/ui';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { postHelpdeskSearch, type HelpdeskSearchCall } from '../../lib/admin-api.client';
import { SEARCH_KINDS, validateSearch } from '../../lib/helpdesk-view';
import { HELPDESK_TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';
import { ResultTable } from './ResultTable';
import './search-form.css';

const PAGE = '/helpdesk';
const ROUTE = '/helpdesk/search';
const KIND_ID = 'helpdesk-kind';
const VALUE_ID = 'helpdesk-value';
const DOB_ID = 'helpdesk-dob';
const RESULTS_ID = 'helpdesk-results';

// An answer of the route that the page shows (401 goes to the sign-in).
type Shown = Exclude<HelpdeskSearchCall, { status: 'ended' }>;

function Results({ shown }: { shown: Shown }): ReactElement {
  if (shown.status === 'forbidden') {
    return (
      <Notice tone="danger" announce>
        {HELPDESK_TEXT.forbidden}
      </Notice>
    );
  }
  if (shown.status === 'failed') {
    return (
      <Notice tone="danger" announce>
        <p>{HELPDESK_TEXT.searchFailed}</p>
        {shown.requestId === undefined ? null : <p>{HELPDESK_TEXT.requestId(shown.requestId)}</p>}
      </Notice>
    );
  }
  const { items, more } = shown.value;
  return (
    <>
      {more ? (
        <Notice tone="info" announce>
          {HELPDESK_TEXT.more}
        </Notice>
      ) : null}
      {items.length === 0 ? (
        <EmptyState title={HELPDESK_TEXT.emptyTitle} body={HELPDESK_TEXT.emptyBody} />
      ) : (
        <ResultTable items={items} />
      )}
    </>
  );
}

export function SearchForm({ token }: { token: string }): ReactElement {
  const errors = useFormErrors();
  const [hydrated, setHydrated] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setHydrated(true);
  }, []);
  // After each answer (a new state object) the heading "Results" takes the focus.
  useEffect(() => {
    if (shown !== null) heading.current?.focus();
  }, [shown]);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      const checked = validateSearch({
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
      const result = await postHelpdeskSearch({
        ...checked.body,
        token: fieldText(data, 'token'),
      });
      if (result.status === 'ended') {
        window.location.assign(endedPath(PAGE));
        return;
      }
      setShown(result);
      errors.setBusy(false);
    });
  };

  const dobError = errors.errorOf(DOB_ID);
  return (
    <>
      <section aria-labelledby="helpdesk-search-heading" className="rb-console-filter">
        <h2 id="helpdesk-search-heading">{HELPDESK_TEXT.searchHeading}</h2>
        <ErrorSummary key={errors.attempt} errors={errors.summary} />
        <form
          role="search"
          className="rb-console-filters rb-console-cols-search"
          aria-labelledby="helpdesk-search-heading"
          method="post"
          action={ROUTE}
          noValidate
          onSubmit={onSubmit}
        >
          <input type="hidden" name="token" value={token} />
          <SelectField
            id={KIND_ID}
            name="kind"
            label={HELPDESK_TEXT.kindLabel}
            required
            options={SEARCH_KINDS.map((kind) => ({
              value: kind,
              label: HELPDESK_TEXT.kindOptions[kind],
            }))}
            error={errors.errorOf(KIND_ID)}
          />
          <TextField
            id={VALUE_ID}
            name="value"
            label={HELPDESK_TEXT.valueLabel}
            required
            autoComplete="off"
            spellCheck={false}
            error={errors.errorOf(VALUE_ID)}
          />
          {/* TextField of @prb/ui has no type date: the classes of the design system fields. */}
          <div className={dobError === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
            <label className="rb-label" htmlFor={DOB_ID}>
              {HELPDESK_TEXT.dobLabel}
            </label>
            <input
              className="rb-input helpdesk-date"
              id={DOB_ID}
              name="dateOfBirth"
              type="date"
              autoComplete="off"
              aria-invalid={dobError === undefined ? undefined : 'true'}
              aria-describedby={dobError === undefined ? undefined : `${DOB_ID}-error`}
            />
            {dobError === undefined ? null : (
              <p className="rb-error-msg" id={`${DOB_ID}-error`}>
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
            {HELPDESK_TEXT.resultsHeading}
          </h2>
          <Results shown={shown} />
        </section>
      )}
    </>
  );
}
