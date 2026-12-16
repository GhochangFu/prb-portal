'use client';
// The edit form of the personal details. The name and the date of birth come from the account
// (R1-06) and show as text, with no input. The husband's name shows only with the status married,
// and the text of the religion only with the religion other (R1-61 P17): a hidden field is not
// mounted, and personalBodyOf does not send its value.
import {
  CATEGORIES,
  COMMUNITIES,
  GENDERS,
  LIMITS,
  MARITAL_STATUSES,
  RELIGIONS,
  checkPersonal,
} from '@prb/profile/rules';
import { ReviewList, SelectField, TextField, formatDate, t, type Lang } from '@prb/ui';
import { useState, type ReactElement } from 'react';
import {
  CATEGORY_KEYS,
  COMMUNITY_KEYS,
  GENDER_KEYS,
  MARITAL_STATUS_KEYS,
  RELIGION_KEYS,
} from './messages';
import { personalBodyOf } from './personalBody';
import { SectionForm } from './SectionForm';
import { useSectionSave } from './useSectionSave';

export interface PersonalFormProps {
  lang: Lang;
  version: number;
  personal: {
    name: string;
    dateOfBirth: string;
    fatherName: string | null;
    motherName: string | null;
    gender: string | null;
    category: string | null;
    maritalStatus: string | null;
    husbandName: string | null;
    religion: string | null;
    religionOther: string | null;
    community: string | null;
  };
}

export function PersonalForm({ lang, version, personal }: PersonalFormProps): ReactElement {
  const [maritalStatus, setMaritalStatus] = useState(personal.maritalStatus ?? '');
  const [religion, setReligion] = useState(personal.religion ?? '');
  const save = useSectionSave({
    lang,
    section: 'personal',
    check: (data) => {
      const body = personalBodyOf(data, version);
      const checked = checkPersonal(body);
      return checked.ok ? { ok: true, body } : checked;
    },
  });
  // The names of the religions and the communities are English on the Bengali page too.
  const english = lang === 'bn' ? 'en' : undefined;
  return (
    <SectionForm lang={lang} title={t(lang, 'profile.section.personal')} save={save}>
      <ReviewList
        lang={lang}
        title={t(lang, 'profile.accountDetails')}
        rows={[
          {
            label: t(lang, 'profile.field.name'),
            value: (
              <>
                {personal.name}
                <span className="rb-dd-sub">{t(lang, 'profile.hint.name')}</span>
              </>
            ),
          },
          {
            label: t(lang, 'profile.field.dateOfBirth'),
            value: formatDate(personal.dateOfBirth, lang),
          },
        ]}
      />
      <TextField
        id="fatherName"
        name="fatherName"
        lang={lang}
        required
        label={t(lang, 'profile.field.fatherName')}
        defaultValue={personal.fatherName ?? ''}
        error={save.errorOf('fatherName')}
      />
      <TextField
        id="motherName"
        name="motherName"
        lang={lang}
        required
        label={t(lang, 'profile.field.motherName')}
        defaultValue={personal.motherName ?? ''}
        error={save.errorOf('motherName')}
      />
      <div className="rb-grid-2">
        <SelectField
          id="gender"
          name="gender"
          lang={lang}
          required
          label={t(lang, 'profile.field.gender')}
          placeholder={t(lang, 'profile.select.gender')}
          options={GENDERS.map((value) => ({ value, label: t(lang, GENDER_KEYS[value]) }))}
          defaultValue={personal.gender ?? ''}
          error={save.errorOf('gender')}
        />
        <SelectField
          id="category"
          name="category"
          lang={lang}
          required
          label={t(lang, 'frame.category')}
          placeholder={t(lang, 'profile.select.category')}
          options={CATEGORIES.map((value) => ({ value, label: t(lang, CATEGORY_KEYS[value]) }))}
          defaultValue={personal.category ?? ''}
          error={save.errorOf('category')}
        />
        <SelectField
          id="maritalStatus"
          name="maritalStatus"
          lang={lang}
          required
          label={t(lang, 'profile.field.maritalStatus')}
          placeholder={t(lang, 'profile.select.maritalStatus')}
          options={MARITAL_STATUSES.map((value) => ({
            value,
            label: t(lang, MARITAL_STATUS_KEYS[value]),
          }))}
          defaultValue={personal.maritalStatus ?? ''}
          error={save.errorOf('maritalStatus')}
          onValueChange={setMaritalStatus}
        />
        {maritalStatus === 'married' ? (
          <TextField
            id="husbandName"
            name="husbandName"
            lang={lang}
            maxLength={LIMITS.husbandName}
            label={t(lang, 'profile.field.husbandName')}
            defaultValue={personal.husbandName ?? ''}
            error={save.errorOf('husbandName')}
          />
        ) : null}
      </div>
      <div className="rb-grid-2">
        <SelectField
          id="religion"
          name="religion"
          lang={lang}
          label={t(lang, 'profile.field.religion')}
          placeholder={t(lang, 'profile.select.religion')}
          options={RELIGIONS.map((value) => ({
            value,
            label: t(lang, RELIGION_KEYS[value]),
            lang: english,
          }))}
          defaultValue={personal.religion ?? ''}
          error={save.errorOf('religion')}
          onValueChange={setReligion}
        />
        {religion === 'other' ? (
          <TextField
            id="religionOther"
            name="religionOther"
            lang={lang}
            required
            maxLength={LIMITS.religionOther}
            label={t(lang, 'profile.field.religionOther')}
            defaultValue={personal.religionOther ?? ''}
            error={save.errorOf('religionOther')}
          />
        ) : null}
      </div>
      <SelectField
        id="community"
        name="community"
        lang={lang}
        label={t(lang, 'profile.field.community')}
        placeholder={t(lang, 'profile.select.community')}
        options={COMMUNITIES.map((value) => ({
          value,
          label: t(lang, COMMUNITY_KEYS[value]),
          lang: english,
        }))}
        defaultValue={personal.community ?? ''}
        error={save.errorOf('community')}
      />
    </SectionForm>
  );
}
