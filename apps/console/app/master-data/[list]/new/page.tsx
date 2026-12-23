// The page that adds a row to a list of the master data (R1-107): only for a super admin (the admin
// group checks master.manage again). After an error of the server the query has the error codes and
// the typed values, but not the reason (planner decision P16).
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import type { ReactElement } from 'react';
import { MasterAddForm } from '../../../../components/master-data/MasterAddForm';
import { pageCall } from '../../../../lib/drive-page.server';
import { masterTokenOf } from '../../../../lib/form-token.server';
import { listOfPath, masterSelectOf } from '../../../../lib/master-page.server';
import {
  addValuesOf,
  canChangeMasters,
  MASTER_LIST_META,
  readMasterFormErrors,
} from '../../../../lib/master-view';
import { MASTER_TEXT } from '../../../../lib/messages';
import type { SearchParams } from '../../../../lib/search-params';

type Params = Promise<{ list: string }>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const list = listOfPath((await params).list);
  const error = readMasterFormErrors('add', await searchParams).length > 0;
  const title = MASTER_TEXT.pageTitle(MASTER_TEXT.addLink(MASTER_LIST_META[list].rowLabel));
  return { title: `${error ? MASTER_TEXT.errorPrefix : ''}${title}` };
}

export default async function MasterAddPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const list = listOfPath((await params).list);
  const path = `/master-data/${list}/new`;
  const call = await pageCall(path);
  if (!canChangeMasters(call.me)) forbidden();
  const { label, rowLabel, parent, hasUnit } = MASTER_LIST_META[list];
  const [parents, units] = await Promise.all([
    parent === null ? null : masterSelectOf(parent, {}, call, path),
    hasUnit ? masterSelectOf('commissionerates', { active: true }, call, path) : null,
  ]);
  const query = await searchParams;
  return (
    <>
      <PageHeader title={MASTER_TEXT.addLink(rowLabel)} />
      <p>
        <a href={`/master-data/${list}`}>{MASTER_TEXT.backToList(label.toLowerCase())}</a>
      </p>
      <MasterAddForm
        list={list}
        url={`/master-data/${list}/act`}
        token={masterTokenOf(call.token, list, null, 'add')}
        parents={parents}
        units={units}
        values={addValuesOf(query)}
        serverErrors={readMasterFormErrors('add', query)}
      />
    </>
  );
}
