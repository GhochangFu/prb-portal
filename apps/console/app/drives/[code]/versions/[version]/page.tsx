// 1 version of the configuration of a drive (R1-29, design §8.3, §8.4): the state, the persons of
// the 2-person publish, the content hash, the reason of a refusal, the result of the stored test
// candidates, a link to the re-check of the applications, and the action controls. A drive code or
// a version that does not have its form gives 404 with no call to the admin group. The console
// decides only which controls it shows (allows() of @prb/staff); the admin group decides what is
// allowed. The notice of an action comes from the query (a closed list).
import { Button, PageHeader, ReviewList } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { ActionForm } from '../../../../../components/drives/ActionForm';
import { ReasonForm } from '../../../../../components/drives/ReasonForm';
import { recheckStateWord } from '../../../../../components/drives/RecheckTables';
import { StatusMessage } from '../../../../../components/drives/StatusMessage';
import { TestCandidateTable } from '../../../../../components/drives/TestCandidateTable';
import { LangText, PersonName } from '../../../../../components/drives/VersionTable';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  getVersion,
  type MeView,
  type PersonView,
  type VersionView,
} from '../../../../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../../../../lib/drive-page.server';
import {
  formatIstDateTime,
  isReasonNotice,
  readNotice,
  stateWord,
  type ReasonNotice,
} from '../../../../../lib/drive-view';
import { formTokenOf } from '../../../../../lib/form-token.server';
import { DRIVE_TEXT, TEXT } from '../../../../../lib/messages';
import { allowsInDrive } from '../../../../../lib/navigation';
import type { SearchParams } from '../../../../../lib/search-params';

const TITLE = DRIVE_TEXT.versionTitle;

// The title starts with "Error: " when the page shows the error of a reason (no JavaScript).
export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const shown = readNotice(await searchParams);
  const error = shown !== undefined && isReasonNotice(shown.notice);
  return { title: error ? `${DRIVE_TEXT.errorPrefix}${TITLE}` : TITLE };
}

// The states from which a super admin can prepare the version.
const PREPARE_FROM = ['recorded', 'refused', 'recheck_refused'];

// A person of a step and the time of the step.
function step(person: PersonView | null, at: string | null): ReactNode {
  if (person === null) return <PersonName person={null} />;
  return (
    <>
      <PersonName person={person} />
      {at === null ? null : `, ${formatIstDateTime(at)}`}
    </>
  );
}

function detailRows(view: VersionView): { label: string; value: ReactNode }[] {
  return [
    { label: DRIVE_TEXT.stateLabel, value: stateWord(view.state) },
    { label: DRIVE_TEXT.recordedLabel, value: formatIstDateTime(view.recordedAt) },
    { label: DRIVE_TEXT.preparedByLabel, value: step(view.preparedBy, view.preparedAt) },
    { label: DRIVE_TEXT.decidedByLabel, value: step(view.decidedBy, view.decidedAt) },
    ...(view.refusalReason === null
      ? []
      : [{ label: TEXT.refusalReason, value: <LangText text={view.refusalReason} /> }]),
    { label: DRIVE_TEXT.publishedByLabel, value: step(view.publishedBy, view.publishedAt) },
    { label: DRIVE_TEXT.contentHashLabel, value: <code>{view.contentHash}</code> },
  ];
}

// The controls of the state for the staff member, or null when there is none.
function Controls({
  view,
  path,
  me,
  token,
  reasonError,
}: {
  view: VersionView;
  path: string;
  me: MeView | undefined;
  token: string;
  reasonError: ReasonNotice | undefined;
}): ReactNode {
  const canPublish = me !== undefined && allowsInDrive(me, 'config.publish', view.driveCode);
  const url = `${path}/act`;
  let controls: ReactNode = null;
  if (canPublish && PREPARE_FROM.includes(view.state)) {
    controls = <ActionForm url={url} action="prepare" token={token} label={TEXT.preparePublish} />;
  } else if (canPublish && view.state === 'prepared') {
    controls =
      view.preparedBy?.id === me.id ? (
        <p>{TEXT.ownVersion}</p>
      ) : (
        <>
          <ActionForm
            url={url}
            action="approve"
            token={token}
            label={TEXT.approve}
            contentHash={view.contentHash}
          >
            <p>
              {`${TEXT.contentHashOfVersion} `}
              <code>{view.contentHash}</code>
            </p>
          </ActionForm>
          <ReasonForm
            url={url}
            action="refuse"
            token={token}
            id="refuse-reason"
            label={TEXT.refuse}
            fieldLabel={TEXT.refusalReason}
            required
            variant="danger"
            serverError={reasonError}
          />
        </>
      );
  } else if (canPublish && view.state === 'approved') {
    controls = (
      <div className="rb-actions">
        <Button variant="primary" href={`${path}/publish`}>
          {TEXT.publish}
        </Button>
      </div>
    );
  } else if (view.state === 'awaiting_recheck') {
    controls = (
      <p>
        <a href={`${path}/recheck`}>{TEXT.recheckLink}</a>
      </p>
    );
  }
  if (controls === null) return null;
  return (
    <section aria-labelledby="actions-heading">
      <h2 id="actions-heading">{TEXT.actionsHeading}</h2>
      {controls}
    </section>
  );
}

export default async function VersionPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string; version: string }>;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const path = `/drives/${code}/versions/${version}`;
  const call = await pageCall(path);
  const view = loadedValue(await getVersion(call.token, call.forward, code, version), path);
  const shown = readNotice(await searchParams);
  const reasonError =
    shown !== undefined && isReasonNotice(shown.notice) ? shown.notice : undefined;
  const { recheck } = view;
  return (
    <>
      <PageHeader title={DRIVE_TEXT.version(view.version)} meta={view.names?.en ?? code} />
      {shown === undefined || reasonError !== undefined ? null : (
        <StatusMessage notice={shown.notice} version={shown.version} />
      )}
      <p>
        <a href={`/drives/${code}`}>{DRIVE_TEXT.allVersions}</a>
      </p>
      <ReviewList title={DRIVE_TEXT.detailsTitle} rows={detailRows(view)} locked />
      <Controls
        view={view}
        path={path}
        me={call.me}
        token={formTokenOf(call.token, code, version)}
        reasonError={reasonError}
      />
      <section aria-labelledby="candidates-heading">
        <h2 id="candidates-heading">{DRIVE_TEXT.candidatesHeading}</h2>
        <TestCandidateTable report={view.testCandidates} />
      </section>
      {recheck === null ? null : (
        <section aria-labelledby="recheck-heading">
          <h2 id="recheck-heading">{DRIVE_TEXT.recheckHeading}</h2>
          <p>
            {DRIVE_TEXT.recheckSummary(
              recheckStateWord(recheck.state),
              formatIstDateTime(recheck.madeAt),
            )}
          </p>
          <p>
            <a href={`${path}/recheck`}>{DRIVE_TEXT.viewRecheck}</a>
          </p>
        </section>
      )}
    </>
  );
}
