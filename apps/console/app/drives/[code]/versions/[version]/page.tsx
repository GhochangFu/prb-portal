// 1 version of the configuration of a drive (R1-29, design §8.3, §8.4): the state, the persons of
// the 2-person publish, the content hash, the reason of a refusal, the result of the stored test
// candidates, the seat matrix (R1-11, read-only), a link to the re-check of the applications, and
// the action controls. A drive code or a version that does not have its form gives 404 with no
// call to the admin group. The console decides only which controls it shows (allows() of
// @prb/staff); the admin group decides what is allowed. The notice of an action comes from the query (a closed list).
import { Button, PageHeader, ReviewList } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { ActionForm } from '../../../../../components/drives/ActionForm';
import { ReasonForm } from '../../../../../components/drives/ReasonForm';
import { recheckStateWord } from '../../../../../components/drives/RecheckTables';
import { SeatMatrixTable } from '../../../../../components/drives/SeatMatrixTable';
import { StatusMessage } from '../../../../../components/drives/StatusMessage';
import { TestCandidateTable } from '../../../../../components/drives/TestCandidateTable';
import { LangText, PersonName, timeOrNone } from '../../../../../components/drives/VersionTable';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  type DriveAction,
  type PersonView,
  type VersionView,
} from '../../../../../lib/admin-api.server';
import { loadedValue, metadataNotFound, readVersion } from '../../../../../lib/drive-page.server';
import {
  formErrorOf,
  formatIstDateTime,
  readNotice,
  stateWord,
  versionControls,
  type ReasonNotice,
} from '../../../../../lib/drive-view';
import { formTokenOf } from '../../../../../lib/form-token.server';
import { DRIVE_TEXT, TEXT } from '../../../../../lib/messages';
import type { SearchParams } from '../../../../../lib/search-params';

const TITLE = DRIVE_TEXT.versionTitle;

type Params = Promise<{ code: string; version: string }>;

// The title starts with "Error: " only when the page shows the refusal form with the error of its
// reason (no JavaScript). A version that is not found has the title of not-found.tsx: the metadata
// calls notFound(). The metadata and the page use the same answer (readVersion).
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const { call, loaded } = await readVersion(`/drives/${code}/versions/${version}`, code, version);
  metadataNotFound(loaded);
  const formError = formErrorOf(readNotice(await searchParams)?.notice);
  if (formError?.form !== 'refuse') return { title: TITLE };
  const shown = loaded.status === 'ok' && versionControls(loaded.value, call.me) === 'decide';
  return { title: shown ? `${DRIVE_TEXT.errorPrefix}${TITLE}` : TITLE };
}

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
    {
      label: DRIVE_TEXT.publishRequestedByLabel,
      value: step(view.publishedBy, view.publishedAt),
    },
    { label: DRIVE_TEXT.wentLiveLabel, value: timeOrNone(view.liveAt) },
    { label: DRIVE_TEXT.contentHashLabel, value: <code>{view.contentHash}</code> },
  ];
}

// The controls of the state for the staff member (versionControls), or null when there is none.
function Controls({
  view,
  path,
  kind,
  tokenOf,
  reasonError,
}: {
  view: VersionView;
  path: string;
  kind: ReturnType<typeof versionControls>;
  /** The form token of an action: each form carries the token of its own action. */
  tokenOf: (action: DriveAction) => string;
  reasonError: ReasonNotice | undefined;
}): ReactNode {
  const url = `${path}/act`;
  let controls: ReactNode = null;
  if (kind === 'prepare') {
    controls = (
      <ActionForm
        url={url}
        action="prepare"
        token={tokenOf('prepare')}
        label={TEXT.preparePublish}
      />
    );
  } else if (kind === 'own_version') {
    controls = <p>{TEXT.ownVersion}</p>;
  } else if (kind === 'decide') {
    controls = (
      <>
        <ActionForm
          url={url}
          action="approve"
          token={tokenOf('approve')}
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
          token={tokenOf('refuse')}
          id="refuse-reason"
          label={TEXT.refuse}
          fieldLabel={TEXT.refusalReason}
          required
          variant="danger"
          serverError={reasonError}
        />
      </>
    );
  } else if (kind === 'publish') {
    controls = (
      <div className="rb-actions">
        <Button variant="primary" href={`${path}/publish`}>
          {TEXT.publish}
        </Button>
      </div>
    );
  } else if (kind === 'recheck_link' || kind === 'recheck_and_publish') {
    controls = (
      <>
        <p>
          <a href={`${path}/recheck`}>{TEXT.recheckLink}</a>
        </p>
        {kind === 'recheck_link' ? null : (
          <div className="rb-actions">
            <Button variant="secondary" href={`${path}/publish`}>
              {TEXT.publishAgain}
            </Button>
          </div>
        )}
      </>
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
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const path = `/drives/${code}/versions/${version}`;
  const { call, loaded } = await readVersion(path, code, version);
  const view = loadedValue(loaded, path);
  const shown = readNotice(await searchParams);
  // A form error is not a status message: the form shows it at its field.
  const formError = formErrorOf(shown?.notice);
  const { recheck } = view;
  return (
    <>
      <PageHeader title={DRIVE_TEXT.version(view.version)} meta={view.names?.en ?? code} />
      {shown === undefined || formError !== undefined ? null : (
        <StatusMessage notice={shown.notice} version={shown.version} />
      )}
      <p>
        <a href={`/drives/${code}`}>{DRIVE_TEXT.allVersions}</a>
      </p>
      <ReviewList title={DRIVE_TEXT.detailsTitle} rows={detailRows(view)} locked />
      <Controls
        view={view}
        path={path}
        kind={versionControls(view, call.me)}
        tokenOf={(action) => formTokenOf(call.token, code, version, action)}
        reasonError={formError?.form === 'refuse' ? formError.error : undefined}
      />
      <section aria-labelledby="candidates-heading">
        <h2 id="candidates-heading">{DRIVE_TEXT.candidatesHeading}</h2>
        <TestCandidateTable report={view.testCandidates} labels={view.labels} />
      </section>
      <SeatMatrixTable seatMatrix={view.seatMatrix} />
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
