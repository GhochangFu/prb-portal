// The page that makes a master row inactive, or active again (R1-107, planner decision P14): only for
// a super admin. It shows where the row is in use before the confirm button. A row that must stay
// active (West Bengal, a commissionerate that a police station names) has the reason and no form.
// The admin group checks the permission and the rules again below its lock.
import { Notice, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import type { ReactElement } from 'react';
import { MasterActiveForm } from '../../../../../components/master-data/MasterActiveForm';
import { MasterUnavailable } from '../../../../../components/master-data/MasterUnavailable';
import { MasterUse } from '../../../../../components/master-data/MasterUse';
import { metadataNotFound } from '../../../../../lib/drive-page.server';
import { masterTokenOf } from '../../../../../lib/form-token.server';
import { masterValue, readMasterRow, rowOfPath } from '../../../../../lib/master-page.server';
import {
  canChangeMasters,
  masterFormErrorText,
  masterRefText,
  masterRowHref,
  masterWordOf,
  readMasterFormErrors,
} from '../../../../../lib/master-view';
import { MASTER_TEXT } from '../../../../../lib/messages';
import type { SearchParams } from '../../../../../lib/search-params';

type Params = Promise<{ list: string; code: string }>;

function actionOf(active: boolean): string {
  return active ? MASTER_TEXT.makeInactive : MASTER_TEXT.makeActive;
}

// The effect of the change, before the confirm button.
function leadOf(list: string, active: boolean, parentInactive: boolean): string {
  if (list === 'commissionerates') {
    return active ? MASTER_TEXT.inactiveCommissionerateLead : MASTER_TEXT.activeCommissionerateLead;
  }
  if (active) return MASTER_TEXT.inactiveLead;
  return parentInactive ? MASTER_TEXT.activeParentLead : MASTER_TEXT.activeLead;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { list, code } = rowOfPath(await params);
  const { loaded } = await readMasterRow(`${masterRowHref(list, code)}/active`, list, code);
  metadataNotFound(loaded);
  if (loaded.status !== 'ok') return { title: MASTER_TEXT.title };
  const { row, inactiveBlock } = loaded.value;
  const error =
    inactiveBlock === null && readMasterFormErrors('active', await searchParams).length > 0;
  const title = MASTER_TEXT.pageTitle(
    MASTER_TEXT.statusTitle(actionOf(row.active), masterRefText(row)),
  );
  return { title: `${error ? MASTER_TEXT.errorPrefix : ''}${title}` };
}

export default async function MasterActivePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { list, code } = rowOfPath(await params);
  const rowPath = masterRowHref(list, code);
  const path = `${rowPath}/active`;
  const { call, loaded } = await readMasterRow(path, list, code);
  if (!canChangeMasters(call.me)) forbidden();
  const detail = masterValue(loaded, path);
  const back = (
    <p>
      <a href={rowPath}>{MASTER_TEXT.backToRow}</a>
    </p>
  );
  if (detail === undefined) {
    return (
      <>
        <PageHeader title={masterWordOf(list)} />
        <MasterUnavailable requestId={call.forward.requestId} />
        {back}
      </>
    );
  }
  const { row, use, inactiveBlock, parentInactive } = detail;
  const inVersions = (use.driveVersions ?? []).length > 0;
  return (
    <>
      <PageHeader
        title={MASTER_TEXT.statusTitle(actionOf(row.active), masterRefText(row))}
        meta={masterWordOf(list)}
        {...(inactiveBlock === null ? { lead: leadOf(list, row.active, parentInactive) } : {})}
      />
      {back}
      {inactiveBlock === null ? null : (
        <Notice tone="warning" title={MASTER_TEXT.notPossibleTitle}>
          {`${masterFormErrorText(inactiveBlock)}.`}
        </Notice>
      )}
      <MasterUse use={use} />
      {inactiveBlock === null ? (
        <>
          {row.active && inVersions ? (
            <Notice tone="warning">{MASTER_TEXT.newCodeRule}</Notice>
          ) : null}
          <MasterActiveForm
            row={row}
            url={`${rowPath}/act`}
            token={masterTokenOf(call.token, list, code, 'active')}
            serverErrors={readMasterFormErrors('active', await searchParams)}
          />
        </>
      ) : null}
    </>
  );
}
