'use client';
// The form that sets, changes or clears the commissionerate of a police station (R1-107).
import type { ReactElement } from 'react';
import type { MasterFormError, MasterOption, MasterRow } from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { MasterChangeForm, RowField } from './MasterChangeForm';

export function MasterUnitForm({
  row,
  units,
  url,
  token,
  serverErrors,
}: {
  row: MasterRow;
  /** The active commissionerates; null: a field for the code. */
  units: readonly MasterOption[] | null;
  url: string;
  token: string;
  serverErrors: readonly MasterFormError[];
}): ReactElement {
  return (
    <MasterChangeForm
      list={row.list}
      action="unit"
      url={url}
      token={token}
      version={row.version}
      heading={MASTER_TEXT.unitHeading}
      button={MASTER_TEXT.unitButton}
      serverErrors={serverErrors}
    >
      {(field) => (
        <RowField
          field={field}
          name="unit"
          label={MASTER_TEXT.commissionerate}
          placeholder={MASTER_TEXT.none}
          options={units}
          value={row.commissionerate?.code ?? ''}
          required={false}
        />
      )}
    </MasterChangeForm>
  );
}
