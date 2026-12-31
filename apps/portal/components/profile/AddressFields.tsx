'use client';
// The fields of 1 address (p11): the line, the state with the district and the police station,
// the post office, the PIN code and the nearest railway station. The names have the prefix of
// the body, for example permanent.pinCode; the ids have a hyphen, for example permanent-pinCode.
// Layout A (R1-78): 1 block with the legend and 1 field grid. The line spans 3 columns, the post
// office and the railway station 2; each field fills its cell (no width, planner decision P9).
import type { AddressView } from '@prb/profile';
import { FieldGrid, FieldGridItem, TextField, t, type IconName, type Lang } from '@prb/ui';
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
  /** R1-93: the locked state of permanent residence (the permanent address only). */
  locked?: { code: string; name: string } | undefined;
}

export function AddressFields({
  lang,
  prefix,
  legend,
  stored,
  errorOf,
  confirmName,
  locked,
}: AddressFieldsProps): ReactElement {
  const text = (
    field: 'line' | 'postOffice' | 'pinCode' | 'railwayStation',
    span: 1 | 2 | 3,
    extra: { inputMode?: 'numeric'; icon?: IconName } = {},
  ): ReactElement => (
    <FieldGridItem span={span}>
      <TextField
        id={`${prefix}-${field}`}
        name={`${prefix}.${field}`}
        lang={lang}
        required
        describedBy={`${prefix}-rules`}
        label={t(lang, `profile.field.${field}`)}
        defaultValue={stored?.[field] ?? ''}
        error={errorOf(`${prefix}-${field}`)}
        {...extra}
      />
    </FieldGridItem>
  );
  return (
    <fieldset className="rb-fieldset rb-profile-block">
      <legend className="rb-legend">{legend}</legend>
      <p className="rb-hint rb-field-rules" id={`${prefix}-rules`}>
        {t(lang, 'profile.rules.address')}
      </p>
      <FieldGrid>
        {text('line', 3, { icon: 'house' })}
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
          locked={locked}
        >
          {text('postOffice', 2)}
          {text('pinCode', 1, { inputMode: 'numeric', icon: 'pin' })}
          {text('railwayStation', 2)}
        </MasterSelects>
      </FieldGrid>
    </fieldset>
  );
}
