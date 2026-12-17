'use client';
// The fields of 1 address (p11): the line, the state with the district and the police station,
// the post office, the PIN code and the nearest railway station. The names have the prefix of
// the body, for example permanent.pinCode; the ids have a hyphen, for example permanent-pinCode.
import type { AddressView } from '@prb/profile';
import { TextField, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { MasterSelects } from './MasterSelects';

export interface AddressFieldsProps {
  lang: Lang;
  prefix: 'permanent' | 'communication';
  legend: string;
  stored: AddressView | null;
  errorOf: (field: string) => string | undefined;
  /** The name and id of the select that confirms the state (the permanent address). */
  confirmName?: string | undefined;
}

export function AddressFields({
  lang,
  prefix,
  legend,
  stored,
  errorOf,
  confirmName,
}: AddressFieldsProps): ReactElement {
  const text = (
    field: 'line' | 'postOffice' | 'pinCode' | 'railwayStation',
    extra: { inputMode?: 'numeric'; width?: 'sm' } = {},
  ): ReactElement => (
    <TextField
      id={`${prefix}-${field}`}
      name={`${prefix}.${field}`}
      lang={lang}
      required
      label={t(lang, `profile.field.${field}`)}
      defaultValue={stored?.[field] ?? ''}
      error={errorOf(`${prefix}-${field}`)}
      {...extra}
    />
  );
  return (
    <fieldset className="rb-fieldset rb-group">
      <legend className="rb-legend">{legend}</legend>
      {text('line')}
      <MasterSelects
        lang={lang}
        prefix={prefix}
        stored={
          stored === null
            ? undefined
            : {
                stateCode: stored.state.code,
                districtCode: stored.district?.code ?? '',
                policeStationCode: stored.policeStation?.code ?? '',
                districtName: stored.districtName ?? '',
                policeStationName: stored.policeStationName ?? '',
              }
        }
        errorOf={errorOf}
        confirmName={confirmName}
      >
        {text('postOffice')}
        {text('pinCode', { inputMode: 'numeric', width: 'sm' })}
        {text('railwayStation')}
      </MasterSelects>
    </fieldset>
  );
}
