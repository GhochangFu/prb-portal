'use client';
// The form of a contact change request (R1-105 Task 15). It checks the values, then sends 1 POST
// with a JSON body to the act route, so an entry is only in this page and in that body: never in a
// URL. After an error, the code step or the question about an open request, the entries stay. The
// button is disabled until the page is hydrated (the browser never sends the form by itself), and a
// second activation while a call runs does nothing. After a success the result replaces the form.
// The form has no file field, and staff never ask the candidate for a code.
import {
  Button,
  ChoiceGroup,
  DetailCard,
  ErrorSummary,
  FormGrid,
  Notice,
  SelectField,
  TextField,
} from '@prb/ui';
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { PROOFS } from '@prb/contact-requests/proofs';
import { postContact } from '../../lib/admin-api.client';
import {
  candidateHref,
  contactErrorOf,
  FIELD,
  formatFrom,
  LOST_KINDS,
  needsEmail,
  needsMobile,
  openRequestOf,
  stateWord,
  validateContact,
  type CandidateRequestView,
  type ClosingDriveView,
  type ContactOutcome,
  type OpenRequestView,
} from '../../lib/contact-view';
import { formatTime } from '../../lib/helpdesk-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';
import { BothWait } from './BothWait';
import { ProblemNotice, type Problem } from './ProblemNotice';
import { ReasonField } from './ReasonField';
import { RenewedNotice, RenewStep } from './RenewStep';
import { ReplacePanel } from './ReplacePanel';

type Created = Extract<ContactOutcome, { kind: 'created' }>;

function Result({ created, page }: { created: Created; page: string }): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <DetailCard
      headingId="contact-result-heading"
      title={CONTACT_TEXT.resultHeading}
      focusable
      titleRef={heading}
    >
      <p>{CONTACT_TEXT.resultBody}</p>
      <DetailCard
        title={CONTACT_TEXT.request}
        rows={[
          { label: CONTACT_TEXT.state, value: stateWord('waiting') },
          { label: CONTACT_TEXT.completableFrom, value: formatFrom(created.completableFrom) },
          { label: CONTACT_TEXT.expiresAt, value: formatTime(created.expiresAt) },
        ]}
      />
      <p>
        <Button variant="secondary" href={page}>
          {CONTACT_TEXT.showRequests}
        </Button>
      </p>
    </DetailCard>
  );
}

export function ContactForm({
  candidateId,
  token,
  hasEmail,
  closingDrives,
  requests,
  history,
}: {
  candidateId: string;
  token: string;
  hasEmail: boolean;
  closingDrives: readonly ClosingDriveView[];
  requests: readonly CandidateRequestView[];
  /** The requests of the candidate, under the form. The result hides them: they are old then. */
  history: ReactNode;
}): ReactElement {
  const page = candidateHref(candidateId);
  const form = useRef<HTMLFormElement>(null);
  const errors = useFormErrors();
  const [hydrated, setHydrated] = useState(false);
  const [lost, setLost] = useState('');
  const [step, setStep] = useState<'form' | 'code' | 'renewed'>('form');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [open, setOpen] = useState<OpenRequestView | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  useEffect(() => {
    setHydrated(true);
    // The browser can put back the kind of an earlier view of the page.
    if (form.current !== null) setLost(fieldText(new FormData(form.current), FIELD.lost));
  }, []);

  const show = (outcome: ContactOutcome, replaces: string | undefined): void => {
    switch (outcome.kind) {
      case 'created':
        setCreated(outcome);
        return;
      case 'ended':
        window.location.assign(endedPath(page));
        return;
      case 'renew':
        setStep('code');
        return;
      case 'open':
        if (outcome.open === null) setProblem({ message: CONTACT_TEXT.openUnknown });
        setOpen(outcome.open);
        return;
      case 'not-found':
        setProblem({ message: CONTACT_TEXT.candidateGone });
        return;
      case 'error': {
        if (outcome.code === 'request_not_open' && replaces !== undefined) {
          // The open request ended before the replace: the next create needs no replace.
          setOpen(null);
          setProblem({ message: CONTACT_TEXT.replaceEnded });
          return;
        }
        // The replace ended the earlier request before the warning failed.
        if (outcome.code === 'notice_failed') setOpen(null);
        const { field, message } = contactErrorOf(outcome, replaces !== undefined);
        if (field === null) setProblem({ message, requestId: outcome.requestId });
        else errors.show([{ field, message }]);
        return;
      }
      default:
        setProblem({ message: CONTACT_TEXT.forbidden });
    }
  };

  const send = (replaces?: string): void => {
    if (form.current === null) return;
    const data = new FormData(form.current);
    errors.run(async () => {
      errors.clear();
      setProblem(null);
      setStep('form');
      if (replaces === undefined) setOpen(null);
      const checked = validateContact({
        lost: fieldText(data, FIELD.lost),
        newMobile: fieldText(data, 'newMobile'),
        newEmail: fieldText(data, 'newEmail'),
        proofKind: fieldText(data, 'proofKind'),
        proofReference: fieldText(data, 'proofReference'),
        reason: fieldText(data, 'reason'),
      });
      if (checked.ok) {
        const body = { ...checked.body, token };
        show(
          await postContact(`${page}/act`, replaces === undefined ? body : { ...body, replaces }),
          replaces,
        );
      } else {
        errors.show(checked.errors);
      }
      errors.setBusy(false);
    });
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    send();
  };
  const onKind = (event: SyntheticEvent<HTMLDivElement>): void => {
    if (event.target instanceof HTMLInputElement) setLost(event.target.value);
  };

  if (created !== null) return <Result created={created} page={page} />;
  const lostError = errors.errorOf(FIELD.lost);
  return (
    <>
      {openRequestOf(requests) === null ? null : (
        <Notice tone="info" title={CONTACT_TEXT.openAtLoad}>
          {CONTACT_TEXT.openAtLoadBody}
        </Notice>
      )}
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
      {step === 'renewed' ? <RenewedNotice text={CONTACT_TEXT.renewedCreate} /> : null}
      {problem === null ? null : <ProblemNotice problem={problem} />}
      {open === null ? null : (
        <ReplacePanel
          open={open}
          busy={errors.busy}
          onReplace={() => {
            send(open.id);
          }}
          onKeep={() => {
            setOpen(null);
            document.getElementById(FIELD.lost)?.focus();
          }}
        />
      )}
      <DetailCard headingId="contact-form-heading" title={CONTACT_TEXT.formHeading}>
        <Notice tone="warning">{CONTACT_TEXT.noCode}</Notice>
        <form
          ref={form}
          method="post"
          action={`${page}/act`}
          className="rb-form"
          autoComplete="off"
          noValidate
          onSubmit={onSubmit}
        >
          <ErrorSummary key={errors.attempt} errors={errors.summary} />
          <FormGrid>
            <div
              className={lostError === undefined ? 'rb-field' : 'rb-field rb-field-error'}
              onChange={onKind}
            >
              <KindChoice hasEmail={hasEmail} error={lostError} />
            </div>
            {lost === 'both' ? <BothWait drives={closingDrives} /> : null}
            {/* A field that the kind does not need is hidden: its entry stays, and is not sent. */}
            <div hidden={!needsMobile(lost)}>
              <TextField
                id={FIELD.newMobile}
                name="newMobile"
                label={CONTACT_TEXT.newMobile}
                hint={CONTACT_TEXT.newMobileHint}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                width="md"
                required
                error={errors.errorOf(FIELD.newMobile)}
              />
            </div>
            <div hidden={!needsEmail(lost)}>
              <TextField
                id={FIELD.newEmail}
                name="newEmail"
                label={CONTACT_TEXT.newEmail}
                type="email"
                inputMode="email"
                autoComplete="off"
                spellCheck={false}
                required
                error={errors.errorOf(FIELD.newEmail)}
              />
            </div>
            <SelectField
              id={FIELD.proofKind}
              name="proofKind"
              label={CONTACT_TEXT.proofKind}
              placeholder={CONTACT_TEXT.proofPlaceholder}
              required
              options={PROOFS.map((proof) => ({ value: proof.kind, label: proof.label }))}
              error={errors.errorOf(FIELD.proofKind)}
            />
            <TextField
              id={FIELD.proofReference}
              name="proofReference"
              label={CONTACT_TEXT.proofReference}
              hint={CONTACT_TEXT.proofReferenceHint}
              autoComplete="off"
              spellCheck={false}
              required
              error={errors.errorOf(FIELD.proofReference)}
            />
            <ReasonField
              id={FIELD.reason}
              label={CONTACT_TEXT.reason}
              hint={CONTACT_TEXT.reasonHint}
              error={errors.errorOf(FIELD.reason)}
            />
            <div className="rb-actions">
              <Button
                variant="primary"
                type="submit"
                disabled={!hydrated}
                busy={errors.busy}
                inactive={errors.busy}
              >
                {CONTACT_TEXT.send}
              </Button>
            </div>
          </FormGrid>
        </form>
      </DetailCard>
      {history}
    </>
  );
}

// The radios of the kind. ChoiceGroup gives the first radio the id of the name: the link of the
// ErrorSummary needs that id, so the name is FIELD.lost too.
function KindChoice({
  hasEmail,
  error,
}: {
  hasEmail: boolean;
  error: string | undefined;
}): ReactElement {
  return (
    <ChoiceGroup
      type="radio"
      name={FIELD.lost}
      legend={CONTACT_TEXT.kindLegend}
      hint={hasEmail ? undefined : CONTACT_TEXT.noEmailHint}
      required
      error={error}
      options={LOST_KINDS.map((kind) => ({ value: kind, label: CONTACT_TEXT.kinds[kind] }))}
    />
  );
}
