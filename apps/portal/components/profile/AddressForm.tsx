'use client';
// The edit form of the address (p11): the permanent address, the question "the same address for
// communication?", and the address for communication when the answer is No. The first empty
// select of each address gives the code required in the browser (the body needs a master code);
// then the rules of @prb/profile/rules check the other fields. The API checks the master codes
// again.
import type { ProfileView } from '@prb/profile';
import { checkAddress, type AddressValues } from '@prb/profile/rules';
import { ChoiceGroup, t, type Lang } from '@prb/ui';
import { useState, type ReactElement } from 'react';
import { AddressFields } from './AddressFields';
import { textOf } from './formData';
import { SectionForm } from './SectionForm';
import { useSectionSave } from './useSectionSave';

export interface AddressFormProps {
  lang: Lang;
  version: number;
  address: ProfileView['address'];
}

const SAME = 'communicationSame';
const MASTER_FIELDS = ['districtCode', 'subdivisionCode', 'policeStationCode'] as const;

function addressOf(data: FormData, prefix: string): AddressValues {
  const value = (field: keyof AddressValues): string => textOf(data, `${prefix}.${field}`);
  return {
    line: value('line'),
    districtCode: value('districtCode'),
    subdivisionCode: value('subdivisionCode'),
    policeStationCode: value('policeStationCode'),
    postOffice: value('postOffice'),
    pinCode: value('pinCode'),
    railwayStation: value('railwayStation'),
  };
}

export function AddressForm({ lang, version, address }: AddressFormProps): ReactElement {
  // A new address has the answer Yes.
  const [same, setSame] = useState(address?.communicationSameAsPermanent !== false);
  const save = useSectionSave({
    lang,
    section: 'address',
    check: (data) => {
      const permanent = addressOf(data, 'permanent');
      const sameAsPermanent = textOf(data, SAME) !== 'no';
      const communication = sameAsPermanent ? null : addressOf(data, 'communication');
      const fields: { path: string; code: string }[] = [];
      const blocks: [string, AddressValues | null][] = [
        ['permanent', permanent],
        ['communication', communication],
      ];
      // Only the first empty select of each address: the selects under it are disabled, so a link
      // of the error summary to them does nothing.
      for (const [prefix, values] of blocks) {
        const empty = MASTER_FIELDS.find((field) => values !== null && values[field] === '');
        if (empty !== undefined) fields.push({ path: `${prefix}.${empty}`, code: 'required' });
      }
      const body = { permanent, communicationSameAsPermanent: sameAsPermanent, communication };
      const checked = checkAddress(body);
      if (!checked.ok) fields.push(...checked.fields);
      return fields.length > 0 ? { ok: false, fields } : { ok: true, body: { version, ...body } };
    },
  });
  return (
    <SectionForm lang={lang} title={t(lang, 'profile.section.address')} save={save}>
      <AddressFields
        lang={lang}
        prefix="permanent"
        legend={t(lang, 'profile.field.permanentAddress')}
        stored={address?.permanent ?? null}
        errorOf={save.errorOf}
      />
      <div
        onChange={(event) => {
          const target = event.target;
          if (target instanceof HTMLInputElement && target.name === SAME) {
            setSame(target.value === 'yes');
          }
        }}
      >
        <ChoiceGroup
          type="radio"
          inline
          required
          name={SAME}
          lang={lang}
          legend={t(lang, 'profile.communicationSame')}
          options={[
            { value: 'yes', label: t(lang, 'profile.yes') },
            { value: 'no', label: t(lang, 'profile.no') },
          ]}
          defaultValues={[same ? 'yes' : 'no']}
        />
      </div>
      {same ? null : (
        <AddressFields
          lang={lang}
          prefix="communication"
          legend={t(lang, 'profile.field.communicationAddress')}
          stored={address?.communication ?? null}
          errorOf={save.errorOf}
        />
      )}
    </SectionForm>
  );
}
