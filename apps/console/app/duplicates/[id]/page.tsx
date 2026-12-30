// 1 duplicate pair (R1-26, design §7, §10): the state, the time of the detection and the score; the
// 2 candidate accounts side by side with only the fields of the match rule; the decision; the
// unlink (R1-50); and the action forms that allows() of @prb/staff gives for the state (the
// confirm and the refusal of an open pair, the unlink of a linked pair). An ID that is not a UUID
// gives 404 with no call to the admin group. The console decides only which forms it shows: the
// admin group checks each action again, and writes the audit event of each read. The notice and
// the form errors come from the query (closed lists).
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache, type ReactElement, type ReactNode } from 'react';
import { DuplicateNotice } from '../../../components/duplicates/DuplicateNotice';
import { PairActionForm } from '../../../components/duplicates/PairActionForm';
import { PairTable } from '../../../components/duplicates/PairTable';
import { ReopenedNote } from '../../../components/duplicates/ReopenedNote';
import { getDuplicate } from '../../../lib/admin-api.server';
import { formatIst } from '../../../lib/audit-view';
import { loadedValue, metadataNotFound, pageCall } from '../../../lib/drive-page.server';
import {
  ENTRY_ID,
  decisionWord,
  pairActions,
  pairQueueState,
  pairRows,
  queueFields,
  queueHref,
  readFormError,
  readPairNotice,
  reasonCodeWord,
  scoreText,
  stateWord,
  type DuplicateAction,
  type DuplicatePairAnswer,
  type FormErrorCode,
} from '../../../lib/duplicate-view';
import { duplicateTokenOf } from '../../../lib/form-token.server';
import { DUPLICATE_TEXT } from '../../../lib/messages';
import { langOf } from '../../../lib/navigation';
import type { SearchParams } from '../../../lib/search-params';

type Params = Promise<{ id: string }>;

// The pair for the page: 1 call to the admin group for each request (generateMetadata and the
// page use the same answer).
const readPair = cache(async (id: string) => {
  const path = `/duplicates/${id}`;
  const call = await pageCall(path);
  return { path, call, loaded: await getDuplicate(call.token, call.forward, id) };
});

// The form error of the query, only when the page shows the form of that action.
function shownFormError(
  query: Awaited<SearchParams>,
  actions: readonly DuplicateAction[],
): { form: DuplicateAction; errors: FormErrorCode[] } | undefined {
  const formError = readFormError(query);
  return formError !== undefined && actions.includes(formError.form) ? formError : undefined;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { id } = await params;
  if (!ENTRY_ID.test(id)) notFound();
  const { call, loaded } = await readPair(id.toLowerCase());
  metadataNotFound(loaded);
  const actions = loaded.status === 'ok' ? pairActions(call.me, loaded.value.status) : [];
  const error = shownFormError(await searchParams, actions) !== undefined;
  return { title: `${error ? DUPLICATE_TEXT.errorPrefix : ''}${DUPLICATE_TEXT.pairTitle}` };
}

/** A text of data: lang="bn" for a Bengali text. */
function DataText({ text }: { text: string }): ReactNode {
  const lang = langOf(text);
  return lang === undefined ? text : <span lang={lang}>{text}</span>;
}

function Rows({ rows }: { rows: readonly { label: string; value: ReactNode }[] }): ReactElement {
  return (
    <dl>
      {rows.map((row) => (
        <div key={row.label} className="rb-review-row">
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="rb-review" aria-labelledby={id}>
      <div className="rb-review-head">
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Decision({ pair }: { pair: DuplicatePairAnswer }): ReactElement {
  const { decision } = pair;
  return (
    <Section id="decision-heading" title={DUPLICATE_TEXT.decisionHeading}>
      {decision === null ? (
        <Rows rows={[{ label: DUPLICATE_TEXT.decision, value: DUPLICATE_TEXT.noDecision }]} />
      ) : (
        <Rows
          rows={[
            { label: DUPLICATE_TEXT.decision, value: decisionWord(decision.decision) },
            { label: DUPLICATE_TEXT.decidedBy, value: <DataText text={decision.decidedBy.name} /> },
            { label: DUPLICATE_TEXT.decidedAt, value: formatIst(decision.decidedAt) },
            {
              label: DUPLICATE_TEXT.reason,
              value:
                decision.reason === null ? (
                  DUPLICATE_TEXT.notGiven
                ) : (
                  <DataText text={decision.reason} />
                ),
            },
          ]}
        />
      )}
    </Section>
  );
}

function Unlink({ unlink }: { unlink: NonNullable<DuplicatePairAnswer['unlink']> }): ReactElement {
  return (
    <Section id="unlink-heading" title={DUPLICATE_TEXT.unlinkHeading}>
      <Rows
        rows={[
          { label: DUPLICATE_TEXT.unlinkedBy, value: <DataText text={unlink.unlinkedBy.name} /> },
          { label: DUPLICATE_TEXT.unlinkedAt, value: formatIst(unlink.unlinkedAt) },
          { label: DUPLICATE_TEXT.reasonCode, value: reasonCodeWord(unlink.reasonCode) },
          { label: DUPLICATE_TEXT.reason, value: <DataText text={unlink.reason} /> },
        ]}
      />
    </Section>
  );
}

// The forms of the actions that allows() gives for the state.
function Forms({
  actions,
  url,
  tokenOf,
  formError,
  queue,
}: {
  actions: readonly DuplicateAction[];
  url: string;
  tokenOf: (action: DuplicateAction) => string;
  formError: { form: DuplicateAction; errors: FormErrorCode[] } | undefined;
  queue: readonly (readonly [string, string])[];
}): ReactNode {
  const errorsOf = (action: DuplicateAction): FormErrorCode[] | undefined =>
    formError?.form === action ? formError.errors : undefined;
  if (actions.includes('confirm') || actions.includes('refuse')) {
    return (
      <section aria-labelledby="decide-heading">
        <h2 id="decide-heading">{DUPLICATE_TEXT.decideHeading}</h2>
        {actions.includes('confirm') ? (
          <PairActionForm
            url={url}
            action="confirm"
            token={tokenOf('confirm')}
            id="confirm-reason"
            fieldLabel={DUPLICATE_TEXT.reasonConfirm}
            label={DUPLICATE_TEXT.confirm}
            variant="primary"
            serverErrors={errorsOf('confirm')}
            queue={queue}
          />
        ) : null}
        {actions.includes('refuse') ? (
          <PairActionForm
            url={url}
            action="refuse"
            token={tokenOf('refuse')}
            id="refuse-reason"
            fieldLabel={DUPLICATE_TEXT.reasonRefuse}
            label={DUPLICATE_TEXT.refuse}
            variant="secondary"
            serverErrors={errorsOf('refuse')}
            queue={queue}
          />
        ) : null}
      </section>
    );
  }
  if (actions.includes('unlink')) {
    return (
      <section aria-labelledby="unlink-form-heading">
        <h2 id="unlink-form-heading">{DUPLICATE_TEXT.unlinkFormHeading}</h2>
        <PairActionForm
          url={url}
          action="unlink"
          token={tokenOf('unlink')}
          id="unlink-reason"
          fieldLabel={DUPLICATE_TEXT.reasonUnlink}
          label={DUPLICATE_TEXT.unlink}
          variant="danger"
          serverErrors={errorsOf('unlink')}
          queue={queue}
        />
      </section>
    );
  }
  return null;
}

export default async function DuplicatePairPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { id: pathId } = await params;
  if (!ENTRY_ID.test(pathId)) notFound();
  const id = pathId.toLowerCase();
  const { path, call, loaded } = await readPair(id);
  const pair = loadedValue(loaded, path);
  const query = await searchParams;
  const actions = pairActions(call.me, pair.status);
  const formError = shownFormError(query, actions);
  // A form error is not a status message: the form shows it at its field.
  const notice = formError === undefined ? readPairNotice(query) : undefined;
  // The queue state (owner review fix 3): the parsed queue values of the query (after the redirect
  // of an action), else of the Referer. The back link and the hidden fields of the forms use only
  // the parsed values.
  const queue = pairQueueState(query, (await headers()).get('referer'));
  const back = queue === null ? '/duplicates' : queueHref(queue, queue.cursor);
  return (
    <>
      <PageHeader title={DUPLICATE_TEXT.pairHeading} />
      {notice === undefined ? null : <DuplicateNotice notice={notice} />}
      <p>
        <a href={back}>{DUPLICATE_TEXT.backToQueue}</a>
      </p>
      <div className="rb-review">
        <Rows
          rows={[
            { label: DUPLICATE_TEXT.state, value: stateWord(pair.status, pair.unlink !== null) },
            { label: DUPLICATE_TEXT.detected, value: formatIst(pair.detectedAt) },
            { label: DUPLICATE_TEXT.score, value: scoreText(pair.score) },
          ]}
        />
      </div>
      {/* No name on this section: the table region of DataTable has the same name (the caption),
          and 2 landmarks with 1 name break the axe rule landmark-unique. */}
      <section>
        <h2 id="accounts-heading">{DUPLICATE_TEXT.accountsHeading}</h2>
        <PairTable rows={pairRows(pair)} />
      </section>
      <ReopenedNote pair={pair} />
      <Decision pair={pair} />
      {pair.unlink === null ? null : <Unlink unlink={pair.unlink} />}
      <Forms
        actions={actions}
        url={`${path}/act`}
        tokenOf={(action) => duplicateTokenOf(call.token, id, action)}
        formError={formError}
        queue={queueFields(queue)}
      />
    </>
  );
}
