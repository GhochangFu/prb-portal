'use client';
// The form of an action of a super admin with a reason and a confirmation: the cancel of a contact
// change request (R1-105), and the lock and the unlock of an account (R1-116). 1 POST with a JSON
// body. An old second factor shows the code step, and the entries stay. After the action the page
// loads again with a notice of a closed list.
import { Button, ChoiceGroup, DetailCard, ErrorSummary } from '@prb/ui';
import { useEffect, useState, type ReactElement, type SyntheticEvent } from 'react';
import { postContact } from '../../lib/admin-api.client';
import {
  contactErrorOf,
  FIELD,
  type Checked,
  type ContactErrorOutcome,
  type ContactOutcome,
} from '../../lib/contact-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';
import { ProblemNotice, type Problem } from './ProblemNotice';
import { ReasonField } from './ReasonField';
import { RenewedNotice, RenewStep } from './RenewStep';

export interface ReasonActionTexts {
  heading: string;
  lead: readonly string[];
  reason: string;
  reasonHint?: string;
  confirmLegend: string;
  confirmLabel: string;
  submit: string;
  /** After a right code: send the action again. */
  renewed: string;
  /** The candidate or the request is not found. */
  gone: string;
}

export function ReasonActionForm({
  page,
  token,
  extra,
  id,
  reasonField,
  variant,
  texts,
  validate,
  noticeOf,
}: {
  /** The page of the form. Its routes are <page>/act and <page>/renew. */
  page: string;
  token: string;
  /** More fields of the body. */
  extra?: Record<string, string>;
  /** The start of the id of the heading. */
  id: string;
  reasonField: string;
  variant: 'danger' | 'primary';
  texts: ReasonActionTexts;
  validate: (input: { reason: string; confirmed: boolean }) => Checked;
  /** The notice of an outcome that loads the page again, or undefined. */
  noticeOf: (outcome: ContactOutcome) => string | undefined;
}): ReactElement {
  const errors = useFormErrors();
  const [hydrated, setHydrated] = useState(false);
  const [step, setStep] = useState<'form' | 'code' | 'renewed'>('form');
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    setHydrated(true);
  }, []);

  const problemOf = (error: ContactErrorOutcome): Problem => ({
    message:
      error.code === 'unavailable' ? contactErrorOf(error).message : CONTACT_TEXT.unavailable,
    requestId: error.requestId,
  });

  // true: the browser leaves the page, and the button stays inactive.
  const show = (outcome: ContactOutcome): boolean => {
    const notice = noticeOf(outcome);
    if (notice !== undefined || outcome.kind === 'ended') {
      window.location.assign(notice === undefined ? endedPath(page) : `${page}?notice=${notice}`);
      return true;
    }
    if (outcome.kind === 'renew') setStep('code');
    else if (outcome.kind === 'not-found') setProblem({ message: texts.gone });
    else if (outcome.kind === 'error') setProblem(problemOf(outcome));
    else setProblem({ message: CONTACT_TEXT.forbidden });
    return false;
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      setProblem(null);
      setStep('form');
      const checked = validate({
        reason: fieldText(data, 'reason'),
        confirmed: fieldText(data, FIELD.confirm) === 'yes',
      });
      if (!checked.ok) {
        errors.show(checked.errors);
      } else if (
        show(await postContact(`${page}/act`, { ...checked.body, ...extra, confirm: 'yes', token }))
      ) {
        return;
      }
      errors.setBusy(false);
    });
  };

  const heading = `${id}-heading`;
  const confirmError = errors.errorOf(FIELD.confirm);
  return (
    <>
      {step === 'code' ? (
        <RenewStep
          url={`${page}/renew`}
          token={token}
          page={page}
          onRenewed={() => {
            setStep('renewed');
          }}
        />
      ) : null}
      {step === 'renewed' ? <RenewedNotice text={texts.renewed} /> : null}
      {problem === null ? null : <ProblemNotice problem={problem} />}
      <DetailCard
        headingId={heading}
        title={texts.heading}
        tone={variant === 'danger' ? 'danger' : undefined}
      >
        {texts.lead.map((text) => (
          <p key={text}>{text}</p>
        ))}
        <form
          method="post"
          action={`${page}/act`}
          className="rb-form"
          autoComplete="off"
          noValidate
          onSubmit={onSubmit}
        >
          <ErrorSummary key={errors.attempt} errors={errors.summary} />
          <ReasonField
            id={reasonField}
            label={texts.reason}
            {...(texts.reasonHint === undefined ? {} : { hint: texts.reasonHint })}
            error={errors.errorOf(reasonField)}
          />
          <div className={confirmError === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
            <ChoiceGroup
              type="checkbox"
              name={FIELD.confirm}
              legend={texts.confirmLegend}
              required
              error={confirmError}
              options={[{ value: 'yes', label: texts.confirmLabel }]}
            />
          </div>
          <div className="rb-actions">
            <Button
              variant={variant}
              type="submit"
              disabled={!hydrated}
              busy={errors.busy}
              inactive={errors.busy}
            >
              {texts.submit}
            </Button>
          </div>
        </form>
      </DetailCard>
    </>
  );
}
