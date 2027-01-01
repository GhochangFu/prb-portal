'use client';
// The frame of a form of a configuration draft (R1-108), in the pattern of MasterChangeForm of
// R1-107: a section with a heading that can take the focus (the act route goes to '#<action>'), and
// a plain POST to the act route with the hidden form token and revision, so that it works with no
// JavaScript. With JavaScript the form first checks the values that the console cannot send: the
// ErrorSummary takes the focus and the typed values stay. The errors of the check are at their
// fields until then. The form is sent 1 time only.
import { ErrorSummary, FormGrid } from '@prb/ui';
import { useEffect, useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import {
  draftFormErrors,
  fieldLabel,
  type DraftAction,
  type DraftNoticeCode,
  type PlacedError,
} from '../../lib/draft-view';
import { useSubmitOnce } from '../drives/SubmitOnceButton';
import { DraftNotice } from './DraftNotice';

/** What the 5 forms of the page share. */
export interface DraftFormFrame {
  /** The act route of the draft. */
  url: string;
  revision: number;
  tokens: Readonly<Record<EditAction, string>>;
  /** The notice of the last save: the form of its part shows it. */
  notice: DraftNoticeCode | undefined;
  /** The errors of the check. */
  errors: readonly PlacedError[];
}
/** The parts of the basic data: each other action has a page or a form of its own. */
export type EditAction = Extract<DraftAction, 'names' | 'dates' | 'edit-window' | 'posts' | 'fees'>;

export interface DraftFormParts {
  /** The text of the error of a field, by the ID of its input. */
  errorOf: (field: string) => string | undefined;
  /** true: the form is sent, and its buttons do nothing more. */
  submitted: boolean;
}

interface Shown {
  attempt: number;
  errors: readonly { field: string; label: string; text: string }[];
}

// The typed texts of the form, with the step of the button.
function fieldsOf(event: SyntheticEvent<HTMLFormElement>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [name, value] of new FormData(event.currentTarget)) {
    if (typeof value === 'string') fields[name] = value;
  }
  const { submitter } = event.nativeEvent as SubmitEvent;
  if (submitter instanceof HTMLButtonElement && submitter.name !== '') {
    fields[submitter.name] = submitter.value;
  }
  return fields;
}

export function DraftForm({
  frame,
  action,
  heading,
  help,
  children,
}: {
  frame: DraftFormFrame;
  action: EditAction;
  heading: string;
  help?: string | undefined;
  children: (parts: DraftFormParts) => ReactNode;
}): ReactElement {
  const once = useSubmitOnce();
  const [shown, setShown] = useState<Shown>({ attempt: 0, errors: [] });
  const typed = shown.attempt > 0;
  const errors = typed ? shown.errors : frame.errors.filter((error) => error.form === action);

  useEffect(() => {
    if (shown.errors.length === 0 || document.title.startsWith(DRAFT_TEXT.errorPrefix)) return;
    document.title = `${DRAFT_TEXT.errorPrefix}${document.title}`;
  }, [shown]);

  const errorOf = (field: string): string | undefined => {
    const texts = errors.filter((error) => error.field === field).map((error) => error.text);
    return texts.length === 0 ? undefined : texts.join(' ');
  };
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    const found = draftFormErrors(action, fieldsOf(event)).map(({ field, error }) => ({
      field,
      label: fieldLabel(field),
      text: DRAFT_TEXT.formErrors[error],
    }));
    if (found.length > 0) {
      event.preventDefault();
      setShown(({ attempt }) => ({ attempt: attempt + 1, errors: found }));
      return;
    }
    once.guard(event);
  };

  return (
    <section className="rb-panel draft-part" aria-labelledby={action}>
      <div className="rb-panel-head">
        <h2 id={action} tabIndex={-1}>
          {heading}
        </h2>
        {help === undefined ? null : <p>{help}</p>}
      </div>
      <div className="rb-panel-body">
        {frame.notice === `${action}-saved` && !typed ? (
          <DraftNotice notice={frame.notice} />
        ) : null}
        <form method="post" action={frame.url} className="rb-form" noValidate onSubmit={onSubmit}>
          <ErrorSummary
            key={shown.attempt}
            errors={shown.errors.map(({ field, label, text }) => ({
              field,
              message: DRAFT_TEXT.errorAt(label, text),
            }))}
          />
          <input type="hidden" name="action" value={action} />
          <input type="hidden" name="token" value={frame.tokens[action]} />
          <input type="hidden" name="revision" value={String(frame.revision)} />
          <FormGrid>{children({ errorOf, submitted: once.submitted })}</FormGrid>
        </form>
      </div>
    </section>
  );
}
