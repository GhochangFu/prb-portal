// The re-check of the applications for a corrigendum (R1-29, design §8.4 corrigendum points 2 and
// 3): the time of the list, the applications that are not eligible now, the fee differences, and
// the count of the applications of another version. A version with no re-check gives 404. A PRB
// admin (corrigendum.approve) gets the forms "Approve the re-check" (an optional reason) and
// "Refuse the re-check" (a reason) while the list waits for the approval. The admin group decides
// what is allowed.
import { DetailCard, DetailGrid, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { ReasonForm } from '../../../../../../components/drives/ReasonForm';
import {
  RecheckCounts,
  RecheckTables,
  recheckStateWord,
} from '../../../../../../components/drives/RecheckTables';
import { StatusMessage } from '../../../../../../components/drives/StatusMessage';
import { DRIVE_CODE, VERSION_NUMBER } from '../../../../../../lib/admin-api.server';
import {
  loadedValue,
  metadataNotFound,
  readRecheck,
} from '../../../../../../lib/drive-page.server';
import {
  canDecideRecheck,
  formErrorOf,
  formatIstDateTime,
  readNotice,
} from '../../../../../../lib/drive-view';
import { formTokenOf } from '../../../../../../lib/form-token.server';
import { DRIVE_TEXT, TEXT } from '../../../../../../lib/messages';
import type { SearchParams } from '../../../../../../lib/search-params';

const TITLE = DRIVE_TEXT.recheckTitle;

type Params = Promise<{ code: string; version: string }>;

// The title starts with "Error: " only when the page shows the decision forms with the error of a
// reason (no JavaScript). A re-check that is not found has the title of not-found.tsx: the
// metadata calls notFound(). The metadata and the page use the same answer (readRecheck).
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const path = `/drives/${code}/versions/${version}/recheck`;
  const { call, loaded } = await readRecheck(path, code, version);
  metadataNotFound(loaded);
  const formError = formErrorOf(readNotice(await searchParams)?.notice);
  if (formError === undefined) return { title: TITLE };
  const shown = loaded.status === 'ok' && canDecideRecheck(loaded.value.state, code, call.me);
  return { title: shown ? `${DRIVE_TEXT.errorPrefix}${TITLE}` : TITLE };
}

export default async function RecheckPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const versionPath = `/drives/${code}/versions/${version}`;
  const path = `${versionPath}/recheck`;
  const { call, loaded } = await readRecheck(path, code, version);
  const recheck = loadedValue(loaded, path);
  const shown = readNotice(await searchParams);
  // A form error is not a status message: the form that was sent shows it at its field.
  const formError = formErrorOf(shown?.notice);
  const canDecide = canDecideRecheck(recheck.state, code, call.me);
  const url = `${versionPath}/act`;
  return (
    <>
      <PageStrip
        title={DRIVE_TEXT.recheckPageHeading(recheck.toVersion)}
        meta={DRIVE_TEXT.recheckMeta(code, recheck.fromVersion, recheck.toVersion)}
      />
      {shown === undefined || formError !== undefined ? null : (
        <StatusMessage notice={shown.notice} version={shown.version} />
      )}
      <p>{DRIVE_TEXT.checkedAt(formatIstDateTime(recheck.madeAt))}</p>
      <p>{DRIVE_TEXT.recheckState(recheckStateWord(recheck.state))}</p>
      <RecheckCounts recheck={recheck} />
      <RecheckTables recheck={recheck} />
      {canDecide ? (
        <DetailCard headingId="decision-heading" title={TEXT.decisionHeading}>
          <DetailGrid>
            <ReasonForm
              url={url}
              action="recheck-approve"
              token={formTokenOf(call.token, code, version, 'recheck-approve')}
              id="recheck-approve-reason"
              label={TEXT.approveRecheck}
              recheckId={recheck.recheckId}
              fieldLabel={TEXT.approvalReason}
              required={false}
              variant="primary"
              serverError={formError?.form === 'approve' ? formError.error : undefined}
              {...(recheck.total === null
                ? {}
                : {
                    tick: {
                      name: 'includeLate',
                      legend: DRIVE_TEXT.includeLateLegend,
                      label: DRIVE_TEXT.includeLate,
                      hint: DRIVE_TEXT.includeLateHint,
                    },
                  })}
            />
            <DetailCard tone="danger">
              <ReasonForm
                url={url}
                action="recheck-refuse"
                token={formTokenOf(call.token, code, version, 'recheck-refuse')}
                id="recheck-refuse-reason"
                label={TEXT.refuseRecheck}
                fieldLabel={TEXT.refusalReason}
                required
                variant="danger"
                serverError={formError?.form === 'refuse' ? formError.error : undefined}
              />
            </DetailCard>
          </DetailGrid>
        </DetailCard>
      ) : null}
      <p>
        <a href={versionPath}>{DRIVE_TEXT.goToVersion(recheck.toVersion)}</a>
      </p>
    </>
  );
}
