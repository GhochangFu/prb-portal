// The re-check of the applications for a corrigendum (R1-29, design §8.4 corrigendum points 2 and
// 3): the time of the list, the applications that are not eligible now, the fee differences, and
// the count of the applications of another version. A version with no re-check gives 404. A PRB
// admin (corrigendum.approve) gets the forms "Approve the re-check" (an optional reason) and
// "Refuse the re-check" (a reason) while the list waits for the approval. The admin group decides
// what is allowed.
import { PageHeader, formatNumber } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { ReasonForm } from '../../../../../../components/drives/ReasonForm';
import { RecheckTables, recheckStateWord } from '../../../../../../components/drives/RecheckTables';
import { StatusMessage } from '../../../../../../components/drives/StatusMessage';
import { DRIVE_CODE, VERSION_NUMBER, getRecheck } from '../../../../../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../../../../../lib/drive-page.server';
import { formatIstDateTime, isReasonNotice, readNotice } from '../../../../../../lib/drive-view';
import { formTokenOf } from '../../../../../../lib/form-token.server';
import { TEXT } from '../../../../../../lib/messages';
import { allowsInDrive } from '../../../../../../lib/navigation';
import type { SearchParams } from '../../../../../../lib/search-params';

const TITLE = 'Re-check of the applications – WBPRB Admin Console';

// The title starts with "Error: " when the page shows the error of a reason (no JavaScript).
export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const shown = readNotice(await searchParams);
  return { title: shown !== undefined && isReasonNotice(shown.notice) ? `Error: ${TITLE}` : TITLE };
}

export default async function RecheckPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string; version: string }>;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const versionPath = `/drives/${code}/versions/${version}`;
  const path = `${versionPath}/recheck`;
  const call = await pageCall(path);
  const recheck = loadedValue(await getRecheck(call.token, call.forward, code, version), path);
  const shown = readNotice(await searchParams);
  const reasonError =
    shown !== undefined && isReasonNotice(shown.notice) ? shown.notice : undefined;
  const canDecide =
    recheck.state === 'awaiting_approval' &&
    call.me !== undefined &&
    allowsInDrive(call.me, 'corrigendum.approve', code);
  const url = `${versionPath}/act`;
  const token = formTokenOf(call.token, code, version);
  return (
    <>
      <PageHeader
        title={`Re-check of the applications for version ${String(recheck.toVersion)}`}
        meta={`Drive ${code}: from version ${String(recheck.fromVersion)} to version ${String(recheck.toVersion)}`}
      />
      {shown === undefined || reasonError !== undefined ? null : (
        <StatusMessage notice={shown.notice} version={shown.version} />
      )}
      <p>{`Checked at ${formatIstDateTime(recheck.madeAt)}`}</p>
      <p>{`State: ${recheckStateWord(recheck.state)}`}</p>
      <p>{`Applications checked: ${formatNumber(recheck.checked)}`}</p>
      <RecheckTables recheck={recheck} />
      {canDecide ? (
        <section aria-labelledby="decision-heading">
          <h2 id="decision-heading">{TEXT.decisionHeading}</h2>
          <ReasonForm
            url={url}
            action="recheck-approve"
            token={token}
            id="recheck-approve-reason"
            label={TEXT.approveRecheck}
            fieldLabel={TEXT.approvalReason}
            required={false}
            variant="primary"
          />
          <ReasonForm
            url={url}
            action="recheck-refuse"
            token={token}
            id="recheck-refuse-reason"
            label={TEXT.refuseRecheck}
            fieldLabel={TEXT.refusalReason}
            required
            variant="danger"
            serverError={reasonError}
          />
        </section>
      ) : null}
      <p>
        <a href={versionPath}>{`Go to version ${String(recheck.toVersion)}`}</a>
      </p>
    </>
  );
}
