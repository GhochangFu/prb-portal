// 1 held application of a drive (R1-68, design §7, owner answer OQ10): the time and the reason of
// the hold, the held application and the valid application side by side, the decision, and the
// decision form of an open hold (release or cancel, with a reason). A drive or an ID of a bad form
// gives 404 with no call to the admin group. The admin group checks hold.decide for the drive and
// writes the audit event of each read. The notice and the form errors come from the query (closed
// lists).
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { HoldDecisionForm } from '../../../../components/holds/HoldDecisionForm';
import { HoldDetail } from '../../../../components/holds/HoldDetail';
import { HoldNotice } from '../../../../components/holds/HoldNotice';
import { DRIVE_CODE, getHold } from '../../../../lib/admin-api.server';
import { loadedValue, metadataNotFound, pageCall } from '../../../../lib/drive-page.server';
import { holdTokenOf } from '../../../../lib/form-token.server';
import {
  HOLD_ID,
  holdHref,
  holdListHref,
  readHoldFormError,
  readHoldNotice,
  type HoldAnswer,
} from '../../../../lib/hold-view';
import { HOLD_TEXT } from '../../../../lib/messages';
import type { SearchParams } from '../../../../lib/search-params';

type Params = Promise<{ drive: string; id: string }>;

// The hold for the page: 1 call to the admin group for each request (generateMetadata and the page
// use the same answer).
const readHold = cache(async (drive: string, id: string) => {
  const path = holdHref(drive, id);
  const call = await pageCall(path);
  return { path, call, loaded: await getHold(call.token, call.forward, drive, id) };
});

// The path values, or notFound() for a drive or an ID of a bad form.
async function pathOf(params: Params): Promise<{ drive: string; id: string }> {
  const { drive, id } = await params;
  if (!DRIVE_CODE.test(drive) || !HOLD_ID.test(id)) notFound();
  return { drive, id: id.toLowerCase() };
}

function isOpen(hold: HoldAnswer): boolean {
  return hold.status === 'open' && hold.decision === null;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { drive, id } = await pathOf(params);
  const { loaded } = await readHold(drive, id);
  metadataNotFound(loaded);
  const error =
    loaded.status === 'ok' &&
    isOpen(loaded.value) &&
    readHoldFormError(await searchParams).length > 0;
  return { title: `${error ? HOLD_TEXT.errorPrefix : ''}${HOLD_TEXT.holdTitle}` };
}

export default async function HoldPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { drive, id } = await pathOf(params);
  const { path, call, loaded } = await readHold(drive, id);
  const hold = loadedValue(loaded, path);
  const query = await searchParams;
  const formErrors = isOpen(hold) ? readHoldFormError(query) : [];
  // A form error is not a status message: the form shows it at its field.
  const notice = formErrors.length === 0 ? readHoldNotice(query) : undefined;
  return (
    <>
      <PageHeader title={HOLD_TEXT.holdHeading} />
      {notice === undefined ? null : <HoldNotice notice={notice} />}
      <p>
        <a href={holdListHref(drive, null)}>{HOLD_TEXT.backToList}</a>
      </p>
      <HoldDetail
        hold={hold}
        form={
          <HoldDecisionForm
            url={`${path}/act`}
            token={holdTokenOf(call.token, drive, id)}
            serverErrors={formErrors}
          />
        }
      />
    </>
  );
}
