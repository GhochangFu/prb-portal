// The page of the send of a draft (R1-108, decisions R12, R13 and R15): the versions that the draft
// does not contain, the check of the present state, the state of the drive database with the step
// of the operator, and for a super admin the form. The admin group checks all of it again. After a
// missing reason the query has a code of a closed list, never the typed text.
import { Notice, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import '../../../../../components/drive-drafts/drive-drafts.css';
import { CheckResult, type ShownCheck } from '../../../../../components/drive-drafts/CheckResult';
import { NewerVersion } from '../../../../../components/drive-drafts/NewerVersion';
import { OperatorStep } from '../../../../../components/drive-drafts/OperatorStep';
import { RequestState } from '../../../../../components/drive-drafts/RequestState';
import { SendForm } from '../../../../../components/drive-drafts/SendForm';
import { DRAFT_TEXT } from '../../../../../lib/draft-messages';
import { draftIdOfPath, readDraft, readShownCheck } from '../../../../../lib/draft-page.server';
import { canWriteDrafts, type DraftView } from '../../../../../lib/draft-view';
import { loadedValue, metadataNotFound } from '../../../../../lib/drive-page.server';
import { draftTokenOf } from '../../../../../lib/form-token.server';
import type { SearchParams } from '../../../../../lib/search-params';

interface Props {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}

const pathOf = (id: string): string => `/drives/config-drafts/${id}/send`;

function shownCheck(path: string, draft: DraftView): Promise<ShownCheck> {
  return draft.state === 'open' ? readShownCheck(path, draft) : Promise.resolve({ kind: 'none' });
}
const passed = (shown: ShownCheck): boolean =>
  shown.kind === 'result' && shown.check.status === 'passed';

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const id = draftIdOfPath((await params).id);
  const path = pathOf(id);
  const title = DRAFT_TEXT.pageTitle(DRAFT_TEXT.sendHeading);
  const { call, loaded } = await readDraft(path, id);
  metadataNotFound(loaded);
  if (loaded.status !== 'ok') return { title };
  // "Error: " only when the page shows the form with the error.
  const error =
    (await searchParams).error === 'reason_required' &&
    canWriteDrafts(call.me) &&
    passed(await shownCheck(path, loaded.value));
  return { title: `${error ? DRAFT_TEXT.errorPrefix : ''}${title}` };
}

export default async function DraftSendPage({
  params,
  searchParams,
}: Props): Promise<ReactElement> {
  const id = draftIdOfPath((await params).id);
  const path = pathOf(id);
  const page = `/drives/config-drafts/${id}`;
  const { call, loaded } = await readDraft(path, id);
  const draft = loadedValue(loaded, path);
  const shown = await shownCheck(path, draft);
  const query = await searchParams;
  const writer = canWriteDrafts(call.me);
  const open = draft.state === 'open';
  const token = (action: 'send' | 'cancel' | 'next-version'): string =>
    draftTokenOf(call.token, id, action);
  return (
    <>
      <PageHeader
        title={DRAFT_TEXT.sendHeading}
        meta={DRAFT_TEXT.draftHeading(draft.driveCode)}
        {...(open ? { lead: DRAFT_TEXT.sendLead(draft.driveCode, draft.version) } : {})}
      />
      <p>
        <a href={page}>{DRAFT_TEXT.backToDraftPage}</a>
      </p>
      <NewerVersion draft={draft} moveToken={writer && open ? token('next-version') : null} />
      {open ? (
        <>
          <CheckResult
            path={path}
            draftPath={page}
            shown={shown}
            opensAt={draft.basic.opensAt}
            editable={false}
          />
          <OperatorStep driveCode={draft.driveCode} database={draft.database} />
          {writer ? (
            <section aria-labelledby="send-heading">
              <h2 id="send-heading">{DRAFT_TEXT.sendFormHeading}</h2>
              {passed(shown) ? (
                <SendForm
                  url={`${page}/act`}
                  token={token('send')}
                  revision={draft.revision}
                  reasonMissing={query.error === 'reason_required'}
                />
              ) : (
                <p>{DRAFT_TEXT.sendAfterCheck}</p>
              )}
            </section>
          ) : null}
        </>
      ) : (
        <>
          <Notice tone="warning">{DRAFT_TEXT.sendClosed}</Notice>
          <RequestState
            draft={draft}
            now={new Date()}
            cancelToken={writer ? token('cancel') : null}
          />
        </>
      )}
    </>
  );
}
