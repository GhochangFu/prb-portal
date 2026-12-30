'use client';
// The edit form of the address (p11): the permanent address with the confirmation of its state
// (R1-93: a locked state of permanent residence is a read-only value, with no confirmation select),
// the question "the same address for communication?", and the address for communication when the
// answer is No. The rules of @prb/profile/rules check the values in the browser. The API checks
// them again, with the master codes.
import type { MasterView, ProfileView } from '@prb/profile';
import { checkAddress, WEST_BENGAL_STATE_CODE, type AddressInput } from '@prb/profile/rules';
import { ChoiceGroup, t, type Lang } from '@prb/ui';
import { useState, type ReactElement } from 'react';
import { AddressFields } from './AddressFields';
import { NO_APPLICATIONS, type ProfileApplications } from './applications';
import { ChangeNotice } from './ChangeNotice';
import { textOf } from './formData';
import { SectionForm } from './SectionForm';
import { addressSavedAs } from './messages';
import { useSectionSave } from './useSectionSave';

export interface AddressFormProps {
  lang: Lang;
  /** R1-152: false: a save that completes the profile opens the preview. Default: true. */
  profileComplete?: boolean;
  version: number;
  address: ProfileView['address'];
  /** R1-93: the stored category, for the status text after the save (addressSavedAs). */
  category?: string | null;
  /** R1-93 (owner answer Q7 b): the locked state of permanent residence; null: no state yet. */
  permanentState?: MasterView | null;
  /** R1-147: the candidate's own applications for the notice. null: the list did not load. */
  applications?: ProfileApplications | null;
}

const SAME = 'communicationSame';
// The select that confirms the state of the permanent address (R1-61 P6). It is checked and not
// stored, so it opens empty.
const CONFIRM = 'confirmPermanentStateCode';
// The address of the fields. No state: the 4 values of the district and the police station are
// null. West Bengal: the 2 codes ('' gives null) and no names. Another state: the 2 names and no
// codes.
function addressOf(data: FormData, prefix: string): AddressInput {
  const value = (field: keyof AddressInput): string => textOf(data, `${prefix}.${field}`);
  const code = (field: 'districtCode' | 'policeStationCode'): string | null =>
    value(field) === '' ? null : value(field);
  const stateCode = value('stateCode') === '' ? null : value('stateCode');
  const westBengal = stateCode === WEST_BENGAL_STATE_CODE;
  const other = stateCode !== null && !westBengal;
  return {
    stateCode,
    line: value('line'),
    districtCode: westBengal ? code('districtCode') : null,
    districtName: other ? value('districtName') : null,
    policeStationCode: westBengal ? code('policeStationCode') : null,
    policeStationName: other ? value('policeStationName') : null,
    postOffice: value('postOffice'),
    pinCode: value('pinCode'),
    railwayStation: value('railwayStation'),
  };
}

export function AddressForm({
  lang,
  profileComplete,
  version,
  address,
  category = null,
  permanentState = null,
  applications = NO_APPLICATIONS,
}: AddressFormProps): ReactElement {
  // A new address has the answer Yes.
  const [same, setSame] = useState(address?.communicationSameAsPermanent !== false);
  const save = useSectionSave({
    lang,
    profileComplete,
    section: 'address',
    // The category of the server answer (owner answer Q9 b).
    savedAs: (after) => addressSavedAs(category, after),
    check: (data) => {
      const permanent = addressOf(data, 'permanent');
      const sameAsPermanent = textOf(data, SAME) !== 'no';
      const communication = sameAsPermanent ? null : addressOf(data, 'communication');
      const confirm = textOf(data, CONFIRM);
      const body = {
        permanent,
        confirmPermanentStateCode: confirm === '' ? null : confirm,
        communicationSameAsPermanent: sameAsPermanent,
        communication,
      };
      const checked = checkAddress(body);
      if (checked.ok) return { ok: true, body: { version, ...body } };
      // No district: the police station select is disabled, so a link of the error summary to
      // it does nothing. Its error does not show.
      const hidden = new Set(
        checked.fields
          .filter((error) => error.code === 'required' && error.path.endsWith('.districtCode'))
          .map((error) => error.path.replace(/districtCode$/, 'policeStationCode')),
      );
      const fields = checked.fields.filter(
        (error) => !(error.code === 'required' && hidden.has(error.path)),
      );
      return { ok: false, fields };
    },
  });
  return (
    <SectionForm
      lang={lang}
      title={t(lang, 'profile.section.address')}
      save={save}
      changeNotice={<ChangeNotice lang={lang} applications={applications} />}
    >
      <AddressFields
        lang={lang}
        prefix="permanent"
        legend={t(lang, 'profile.field.permanentAddress')}
        stored={address?.permanent ?? null}
        errorOf={save.errorOf}
        confirmName={CONFIRM}
        locked={
          permanentState === null
            ? undefined
            : {
                code: permanentState.code,
                name: lang === 'bn' ? permanentState.nameBn : permanentState.nameEn,
              }
        }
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
