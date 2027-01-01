// 1 row of the master data (R1-107): its values, a warning when a parent is inactive, and where the
// row is in use. A super admin also has the forms for the names and for the commissionerate (a
// police station), and the link to the page that makes the row inactive or active again. The admin
// group checks each call again and writes the audit event of the read. The notice and the form errors
// come from the query (closed lists).
import { Button, DetailCard, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { MasterNamesForm } from '../../../../components/master-data/MasterNamesForm';
import { MasterNotice } from '../../../../components/master-data/MasterNotice';
import { MasterRowView } from '../../../../components/master-data/MasterRowView';
import { MasterUnavailable } from '../../../../components/master-data/MasterUnavailable';
import { MasterUnitForm } from '../../../../components/master-data/MasterUnitForm';
import { MasterUse } from '../../../../components/master-data/MasterUse';
import { metadataNotFound } from '../../../../lib/drive-page.server';
import { masterTokenOf } from '../../../../lib/form-token.server';
import {
  masterSelectOf,
  masterValue,
  readMasterRow,
  rowOfPath,
} from '../../../../lib/master-page.server';
import {
  canChangeMasters,
  MASTER_LIST_META,
  masterRefText,
  masterRowHref,
  masterWordOf,
  readMasterFormErrors,
  readMasterNotice,
} from '../../../../lib/master-view';
import { MASTER_TEXT } from '../../../../lib/messages';
import type { SearchParams } from '../../../../lib/search-params';

type Params = Promise<{ list: string; code: string }>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { list, code } = rowOfPath(await params);
  const { call, loaded } = await readMasterRow(masterRowHref(list, code), list, code);
  metadataNotFound(loaded);
  const query = await searchParams;
  const error =
    canChangeMasters(call.me) &&
    [...readMasterFormErrors('names', query), ...readMasterFormErrors('unit', query)].length > 0;
  const name = loaded.status === 'ok' ? masterRefText(loaded.value.row) : masterWordOf(list);
  return { title: `${error ? MASTER_TEXT.errorPrefix : ''}${MASTER_TEXT.pageTitle(name)}` };
}

export default async function MasterRowPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { list, code } = rowOfPath(await params);
  const { label, hasUnit } = MASTER_LIST_META[list];
  const path = masterRowHref(list, code);
  const { call, loaded } = await readMasterRow(path, list, code);
  const detail = masterValue(loaded, path);
  const back = (
    <p>
      <a href={`/master-data/${list}`}>{MASTER_TEXT.backToList(label.toLowerCase())}</a>
    </p>
  );
  if (detail === undefined) {
    return (
      <>
        <PageStrip title={masterWordOf(list)} />
        <MasterUnavailable requestId={call.forward.requestId} />
        {back}
      </>
    );
  }
  const { row } = detail;
  const canChange = canChangeMasters(call.me);
  const query = await searchParams;
  const nameErrors = readMasterFormErrors('names', query);
  const unitErrors = hasUnit ? readMasterFormErrors('unit', query) : [];
  // A form error is not a status message: the form shows it at its field.
  const notice =
    nameErrors.length + unitErrors.length === 0 ? readMasterNotice(query.notice) : undefined;
  const url = `${path}/act`;
  return (
    <>
      <PageStrip title={masterRefText(row)} meta={masterWordOf(list)} />
      {notice === undefined ? null : <MasterNotice notice={notice.notice} />}
      {back}
      <div className="rb-stack-panels">
        {detail.parentInactive ? (
          <Notice tone="warning">{MASTER_TEXT.parentInactive}</Notice>
        ) : null}
        <MasterRowView row={row} />
      </div>
      <MasterUse use={detail.use} />
      {canChange ? (
        <>
          <MasterNamesForm
            row={row}
            url={url}
            token={masterTokenOf(call.token, list, code, 'names')}
            serverErrors={nameErrors}
          />
          {hasUnit ? (
            <MasterUnitForm
              row={row}
              units={await masterSelectOf('commissionerates', { active: true }, call, path)}
              url={url}
              token={masterTokenOf(call.token, list, code, 'unit')}
              serverErrors={unitErrors}
            />
          ) : null}
          <DetailCard headingId="status" title={MASTER_TEXT.status}>
            <p>
              <Button variant="secondary" href={`${path}/active`}>
                {row.active ? MASTER_TEXT.makeInactive : MASTER_TEXT.makeActive}
              </Button>
            </p>
          </DetailCard>
        </>
      ) : null}
    </>
  );
}
