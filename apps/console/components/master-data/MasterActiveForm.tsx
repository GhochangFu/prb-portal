'use client';
// The confirm form of the page "make inactive" or "make active again" (R1-107, planner decision
// P14): the reason and the button. The page shows the use of the row before it.
import type { ReactElement } from 'react';
import type { MasterFormError, MasterRow } from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { MasterChangeForm } from './MasterChangeForm';

export function MasterActiveForm({
  row,
  url,
  token,
  serverErrors,
}: {
  row: MasterRow;
  url: string;
  token: string;
  serverErrors: readonly MasterFormError[];
}): ReactElement {
  return (
    <MasterChangeForm
      list={row.list}
      action="active"
      url={url}
      token={token}
      version={row.version}
      heading={MASTER_TEXT.confirmHeading}
      button={row.active ? MASTER_TEXT.makeInactive : MASTER_TEXT.makeActive}
      variant={row.active ? 'danger' : 'primary'}
      serverErrors={serverErrors}
    >
      {() => <input type="hidden" name="active" value={row.active ? 'false' : 'true'} />}
    </MasterChangeForm>
  );
}
