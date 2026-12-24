'use client';
// The form that adds a master row (R1-107): the code, the parent, the commissionerate (a police
// station), the 2 names and the reason. The typed values stay after an error of the server (planner
// decision P16), but not the reason.
import { TextField } from '@prb/ui';
import type { ReactElement } from 'react';
import {
  MASTER_LIST_META,
  masterWordOf,
  type AddValues,
  type MasterFormError,
  type MasterListKey,
  type MasterOption,
} from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { MasterChangeForm, NameFields, RowField } from './MasterChangeForm';

export function MasterAddForm({
  list,
  url,
  token,
  parents,
  units,
  values,
  serverErrors,
}: {
  list: MasterListKey;
  url: string;
  token: string;
  /** The rows of the parent list; null: a field for the code. */
  parents: readonly MasterOption[] | null;
  /** The active commissionerates; null: a field for the code. */
  units: readonly MasterOption[] | null;
  values: AddValues;
  serverErrors: readonly MasterFormError[];
}): ReactElement {
  const { rowLabel, parent, hasUnit } = MASTER_LIST_META[list];
  return (
    <MasterChangeForm
      list={list}
      action="add"
      url={url}
      token={token}
      button={MASTER_TEXT.addButton(rowLabel)}
      serverErrors={serverErrors}
    >
      {(field) => (
        <>
          <TextField
            {...field('code')}
            name="code"
            label={MASTER_TEXT.code}
            hint={list === 'states' ? MASTER_TEXT.stateCodeHint : MASTER_TEXT.codeHint}
            defaultValue={values.code}
            width="sm"
            autoComplete="off"
            spellCheck={false}
            required
          />
          {parent === null ? null : (
            <RowField
              field={field}
              name="parent"
              label={masterWordOf(parent)}
              placeholder={MASTER_TEXT.selectParent(MASTER_LIST_META[parent].rowLabel)}
              hint={MASTER_TEXT.parentHint}
              options={parents}
              value={values.parent}
              required
            />
          )}
          {hasUnit ? (
            <RowField
              field={field}
              name="unit"
              label={MASTER_TEXT.commissionerate}
              placeholder={MASTER_TEXT.none}
              options={units}
              value={values.unit}
              required={false}
            />
          ) : null}
          <NameFields field={field} nameEn={values.nameEn} nameBn={values.nameBn} />
        </>
      )}
    </MasterChangeForm>
  );
}
