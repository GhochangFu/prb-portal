'use client';
// The form that corrects the 2 names of a master row (R1-107).
import type { ReactElement } from 'react';
import type { MasterFormError, MasterRow } from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { MasterChangeForm, NameFields } from './MasterChangeForm';

export function MasterNamesForm({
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
      action="names"
      url={url}
      token={token}
      version={row.version}
      heading={MASTER_TEXT.namesHeading}
      button={MASTER_TEXT.namesButton}
      serverErrors={serverErrors}
    >
      {(field) => <NameFields field={field} nameEn={row.nameEn} nameBn={row.nameBn} />}
    </MasterChangeForm>
  );
}
