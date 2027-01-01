// 1 version of the configuration of a drive (R1-29, design §8.3, §8.4): the state, the persons of
// the 2-person publish, the content hash, the reason of a refusal, who withdrew the version, when
// and why (R1-56), the result of the stored test candidates, the seat matrix (R1-11, read-only), a link to the re-check of the applications,
// the source of its draft and its files for git (R1-108), and the action controls. A drive code or a version that does not have its form gives 404 with no
// call to the admin group. The console decides only which controls it shows (allows() of
// @prb/staff); the admin group decides what is allowed. The notice of an action comes from the query (a closed list).
import {
  Button,
  DetailCard,
  DetailGrid,
  formatNumber,
  Notice,
  type PagePart,
  PageStrip,
  PartsList,
} from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { ActionForm } from '../../../../../components/drives/ActionForm';
import { ReasonForm } from '../../../../../components/drives/ReasonForm';
import { recheckStateWord } from '../../../../../components/drives/RecheckTables';
import { SeatMatrixTable } from '../../../../../components/drives/SeatMatrixTable';
import { StatusMessage } from '../../../../../components/drives/StatusMessage';
import { TestCandidateTable } from '../../../../../components/drives/TestCandidateTable';
import { VersionFiles } from '../../../../../components/drives/VersionFiles';
import {
  LangText,
  PersonName,
  timeOrNone,
  VersionState,
} from '../../../../../components/drives/VersionTable';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  type DriveAction,
  type PersonView,
  type VersionView,
} from '../../../../../lib/admin-api.server';
import { DRAFT_TEXT } from '../../../../../lib/draft-messages';
import { canWriteDrafts, startHref } from '../../../../../lib/draft-view';
import { loadedValue, metadataNotFound, readVersion } from '../../../../../lib/drive-page.server';
import {
  formErrorOf,
  formatIstDateTime,
  readNotice,
  versionControls,
  type FormError,
  type ReasonNotice,
} from '../../../../../lib/drive-view';
import { formTokenOf } from '../../../../../lib/form-token.server';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT, wordOf } from '../../../../../lib/messages';
import type { SearchParams } from '../../../../../lib/search-params';

const TITLE = DRIVE_TEXT.versionTitle;

type Params = Promise<{ code: string; version: string }>;

// The error of the withdraw form (R1-56): only when the page shows the form (the control kind
// publish). A too long reason on this page is the error of the withdraw form.
function withdrawError(
  formError: FormError | undefined,
  kind: ReturnType<typeof versionControls>,
): ReasonNotice | undefined {
  if (kind !== 'publish' || formError === undefined) return undefined;
  if (formError.form === 'withdraw') return formError.error;
  return formError.form === 'refuse' && formError.error === 'reason_too_long'
    ? 'reason_too_long'
    : undefined;
}

// The title starts with "Error: " only when the page shows the refusal form or the withdraw form
// with the error of its reason (no JavaScript). A version that is not found has the title of not-found.tsx: the metadata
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
  if (formError === undefined || loaded.status !== 'ok') return { title: TITLE };
  const kind = versionControls(loaded.value, call.me);
  const shown =
    (formError.form === 'refuse' && kind === 'decide') ||
    withdrawError(formError, kind) !== undefined;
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

// The 3 rows of a withdrawn version: who, when (as the time of the decision) and why.
function withdrawRows(view: VersionView): { label: string; value: ReactNode }[] {
  return [
    { label: DRIVE_TEXT.withdrawnBy, value: <PersonName person={view.withdrawnBy} /> },
    { label: DRIVE_TEXT.withdrawnAt, value: timeOrNone(view.withdrawnAt) },
    {
      label: DRIVE_TEXT.withdrawalReason,
      value:
        view.withdrawalReason === null ? (
          DRIVE_TEXT.none
        ) : (
          <LangText text={view.withdrawalReason} />
        ),
    },
  ];
}

function detailRows(view: VersionView): { label: string; value: ReactNode }[] {
  return [
    { label: DRIVE_TEXT.stateLabel, value: <VersionState state={view.state} /> },
    ...(view.state === 'withdrawn' ? withdrawRows(view) : []),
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

// The source of a version from a draft, in each state (R1-108): the approver also sees that an old
// version is the base, and can compare it with the version before this one.
function Origin({ view }: { view: VersionView }): ReactNode {
  if (view.origin === null) return null;
  const { sourceDrive, sourceVersion } = view.origin;
  const source = <p>{DRIVE_TEXT.origin(sourceVersion, sourceDrive)}</p>;
  const before = view.version - 1;
  if (sourceDrive !== view.driveCode || sourceVersion >= before) return source;
  return (
    <div className="draft-points">
      <Notice tone="warning">
        {source}
        <p>{DRIVE_TEXT.notContained(sourceVersion + 1, before)}</p>
        <p>
          <a
            href={`/drives/${view.driveCode}/compare?from=${String(sourceVersion)}&to=${String(before)}`}
          >
            {DRAFT_TEXT.compareLink(sourceVersion, before)}
          </a>
        </p>
      </Notice>
    </div>
  );
}

// The link to the confirm page of the publish. While a re-check works (R1-92): a text, no link.
function PublishLink({
  running,
  variant,
  href,
  children,
}: {
  running: boolean;
  variant: 'primary' | 'secondary';
  href: string;
  children: string;
}): ReactNode {
  if (running) return <p>{TEXT.recheckRunning}</p>;
  return (
    <div className="rb-actions">
      <Button variant={variant} href={href}>
        {children}
      </Button>
    </div>
  );
}

// The re-check run that works or failed (R1-92).
function RecheckRun({
  run,
  path,
}: {
  run: NonNullable<VersionView['recheckRun']>;
  path: string;
}): ReactNode {
  const startedAt = formatIstDateTime(run.startedAt);
  if (run.state === 'running') {
    return (
      <>
        <p>
          {DRIVE_TEXT.runProgress(formatNumber(run.checked), formatNumber(run.total), startedAt)}
        </p>
        <p>
          <a href={path}>{DRIVE_TEXT.runReload}</a>
        </p>
      </>
    );
  }
  const words = DRIVE_WORDS.recheckFailure;
  return (
    <Notice tone="warning">
      <p>{`${DRIVE_TEXT.runFailed(startedAt)} ${DRIVE_TEXT.runNoList}`}</p>
      <p>{wordOf(words, run.failure, words.internal)}</p>
    </Notice>
  );
}

// The controls of the state for the staff member (versionControls), or null when there is none.
function Controls({
  view,
  path,
  kind,
  tokenOf,
  reasonError,
  withdrawReasonError,
}: {
  view: VersionView;
  path: string;
  kind: ReturnType<typeof versionControls>;
  /** The form token of an action: each form carries the token of its own action. */
  tokenOf: (action: DriveAction) => string;
  reasonError: ReasonNotice | undefined;
  withdrawReasonError: ReasonNotice | undefined;
}): ReactNode {
  const url = `${path}/act`;
  const running = view.recheckRun?.state === 'running';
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
  } else if (kind === 'own_version' || kind === 'changed_draft') {
    controls = (
      <>
        <p>{kind === 'own_version' ? TEXT.ownVersion : TEXT.changedDraft}</p>
        {view.decision?.anySuperAdminLeft === false ? (
          <Notice tone="warning">{TEXT.noApproverLeft}</Notice>
        ) : null}
      </>
    );
  } else if (kind === 'decide') {
    controls = (
      <DetailGrid>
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
        <DetailCard tone="danger">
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
        </DetailCard>
      </DetailGrid>
    );
  } else if (kind === 'publish') {
    controls = (
      <PublishLink running={running} variant="primary" href={`${path}/publish`}>
        {TEXT.publish}
      </PublishLink>
    );
  } else if (kind === 'recheck_link' || kind === 'recheck_and_publish') {
    controls = (
      <>
        <p>
          <Button variant="secondary" href={`${path}/recheck`}>
            {TEXT.recheckLink}
          </Button>
        </p>
        {kind === 'recheck_link' ? null : (
          <PublishLink running={running} variant="secondary" href={`${path}/publish`}>
            {TEXT.publishAgain}
          </PublishLink>
        )}
      </>
    );
  }
  if (controls === null) return null;
  return (
    <>
      <DetailCard id="actions" title={TEXT.actionsHeading}>
        {controls}
      </DetailCard>
      {kind === 'publish' ? (
        <DetailCard id="withdraw" title={DRIVE_TEXT.withdrawVersion} tone="danger">
          <ReasonForm
            url={url}
            action="withdraw"
            token={tokenOf('withdraw')}
            id="withdraw-reason"
            label={DRIVE_TEXT.withdrawVersion}
            fieldLabel={DRIVE_TEXT.withdrawalReason}
            hint={DRIVE_TEXT.withdrawHint}
            requiredMessage={DRIVE_TEXT.withdrawalReasonRequired}
            required
            variant="danger"
            serverError={withdrawReasonError}
          />
        </DetailCard>
      ) : null}
    </>
  );
}

// The list of the parts has each card of the page, in the same order.
function partsOf(view: VersionView, kind: ReturnType<typeof versionControls>): PagePart[] {
  return [
    { id: 'details', title: DRIVE_TEXT.detailsTitle },
    ...(kind === undefined ? [] : [{ id: 'actions', title: TEXT.actionsHeading }]),
    ...(kind === 'publish' ? [{ id: 'withdraw', title: DRIVE_TEXT.withdrawVersion }] : []),
    { id: 'files', title: DRIVE_TEXT.filesHeading },
    { id: 'candidates', title: DRIVE_TEXT.candidatesHeading },
    { id: 'seat-matrix', title: DRIVE_TEXT.seatMatrixHeading },
    ...(view.recheck === null && view.recheckRun === null
      ? []
      : [{ id: 'recheck', title: DRIVE_TEXT.recheckHeading }]),
  ];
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
  const kind = versionControls(view, call.me);
  const { recheck, recheckRun } = view;
  return (
    <>
      <PageStrip
        title={DRIVE_TEXT.version(view.version)}
        meta={view.names?.en ?? code}
        actions={
          canWriteDrafts(call.me)
            ? [
                {
                  label: DRAFT_TEXT.makeDraft,
                  href: startHref(code, version),
                  variant: 'secondary',
                },
              ]
            : []
        }
      />
      {shown === undefined || formError !== undefined ? null : (
        <StatusMessage notice={shown.notice} version={shown.version} />
      )}
      <p>
        <a href={`/drives/${code}`}>{DRIVE_TEXT.allVersions}</a>
      </p>
      <Origin view={view} />
      <PartsList label={DRIVE_TEXT.partsLabel} parts={partsOf(view, kind)}>
        <DetailCard id="details" title={DRIVE_TEXT.detailsTitle} rows={detailRows(view)} />
        <Controls
          view={view}
          path={path}
          kind={kind}
          tokenOf={(action) => formTokenOf(call.token, code, version, action)}
          reasonError={formError?.form === 'refuse' ? formError.error : undefined}
          withdrawReasonError={withdrawError(formError, kind)}
        />
        <VersionFiles
          driveCode={code}
          version={view.version}
          hasTestSet={view.testCandidates.status !== 'missing'}
        />
        <DetailCard id="candidates" title={DRIVE_TEXT.candidatesHeading}>
          <TestCandidateTable report={view.testCandidates} labels={view.labels} />
        </DetailCard>
        <SeatMatrixTable seatMatrix={view.seatMatrix} />
        {recheck === null && recheckRun === null ? null : (
          <DetailCard id="recheck" title={DRIVE_TEXT.recheckHeading}>
            {recheckRun === null ? null : <RecheckRun run={recheckRun} path={path} />}
            {recheck === null ? null : (
              <>
                <p>
                  {DRIVE_TEXT.recheckSummary(
                    recheckStateWord(recheck.state),
                    formatIstDateTime(recheck.madeAt),
                  )}
                </p>
                <p>
                  <Button variant="secondary" href={`${path}/recheck`}>
                    {DRIVE_TEXT.viewRecheck}
                  </Button>
                </p>
              </>
            )}
          </DetailCard>
        )}
      </PartsList>
    </>
  );
}
