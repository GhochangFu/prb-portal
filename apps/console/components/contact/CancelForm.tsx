'use client';
// The cancel of a waiting contact change request by a super admin (R1-105): a reason and a
// confirmation, then 1 POST with a JSON body. An old second factor shows the code step, and the
// entries stay. After the cancel the page loads again with a notice of a closed list.
import { Button, ChoiceGroup, ErrorSummary } from '@prb/ui';
import { useEffect, useState, type ReactElement, type SyntheticEvent } from 'react';
import { postContact } from '../../lib/admin-api.client';
import {
  contactErrorOf,
  FIELD,
  requestHref,
  validateCancel,
  type ContactNoticeKey,
  type ContactOutcome,
} from '../../lib/contact-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';
import { ProblemNotice, type Problem } from './ProblemNotice';
import { ReasonField } from './ReasonField';
import { RenewedNotice, RenewStep } from './RenewStep';

export function CancelForm({ id, token }: { id: string; token: string }): ReactElement {
  const page = requestHref(id);
  const errors = useFormErrors();
  const [hydrated, setHydrated] = useState(false);
  const [step, setStep] = useState<'form' | 'code' | 'renewed'>('form');
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    setHydrated(true);
  }, []);

  // true: the browser leaves the page, and the button stays inactive.
  const show = (outcome: ContactOutcome): boolean => {
    const leave = (target: string): true => {
      window.location.assign(target);
      return true;
    };
    const withNotice = (notice: ContactNoticeKey): true => leave(`${page}?notice=${notice}`);
    switch (outcome.kind) {
      case 'cancelled':
        return withNotice('cancelled');
      case 'ended':
        return leave(endedPath(page));
      case 'renew':
        setStep('code');
        return false;
      case 'not-found':
        setProblem({ message: CONTACT_TEXT.requestGone });
        return false;
      case 'error':
        if (outcome.code === 'request_not_open') return withNotice('not-open');
        setProblem({
          message:
            outcome.code === 'unavailable'
              ? contactErrorOf(outcome).message
              : CONTACT_TEXT.unavailable,
          requestId: outcome.requestId,
        });
        return false;
      default:
        setProblem({ message: CONTACT_TEXT.forbidden });
        return false;
    }
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      setProblem(null);
      setStep('form');
      const checked = validateCancel({
        reason: fieldText(data, 'reason'),
        confirmed: fieldText(data, FIELD.confirm) === 'yes',
      });
      if (!checked.ok) {
        errors.show(checked.errors);
      } else if (
        show(await postContact(`${page}/act`, { ...checked.body, confirm: 'yes', token }))
      ) {
        return;
      }
      errors.setBusy(false);
    });
  };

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
      {step === 'renewed' ? <RenewedNotice text={CONTACT_TEXT.renewedCancel} /> : null}
      {problem === null ? null : <ProblemNotice problem={problem} />}
      <section aria-labelledby="contact-cancel-heading">
        <h2 id="contact-cancel-heading">{CONTACT_TEXT.cancelHeading}</h2>
        <p>{CONTACT_TEXT.cancelLead}</p>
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
            id={FIELD.cancelReason}
            label={CONTACT_TEXT.cancelReason}
            error={errors.errorOf(FIELD.cancelReason)}
          />
          <div className={confirmError === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
            <ChoiceGroup
              type="checkbox"
              name={FIELD.confirm}
              legend={CONTACT_TEXT.confirmLegend}
              required
              error={confirmError}
              options={[{ value: 'yes', label: CONTACT_TEXT.confirmLabel }]}
            />
          </div>
          <div className="rb-actions">
            <Button
              variant="danger"
              type="submit"
              disabled={!hydrated}
              busy={errors.busy}
              inactive={errors.busy}
            >
              {CONTACT_TEXT.cancel}
            </Button>
          </div>
        </form>
      </section>
    </>
  );
}
