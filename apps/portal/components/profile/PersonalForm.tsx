'use client';
// The edit form of the personal details. The name and the date of birth come from the account
// (R1-06) and show as text, with no input.
import { CATEGORIES, GENDERS, checkPersonal } from '@prb/profile/rules';
import { ReviewList, SelectField, TextField, formatDate, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { textOf } from './formData';
import { CATEGORY_KEYS, GENDER_KEYS } from './messages';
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
  };
}

export function PersonalForm({ lang, version, personal }: PersonalFormProps): ReactElement {
  const save = useSectionSave({
    lang,
    section: 'personal',
    check: (data) => {
      const values = {
        fatherName: textOf(data, 'fatherName'),
        motherName: textOf(data, 'motherName'),
        gender: textOf(data, 'gender'),
        category: textOf(data, 'category'),
      };
      const checked = checkPersonal(values);
      return checked.ok ? { ok: true, body: { version, ...values } } : checked;
    },
  });
  return (
    <SectionForm lang={lang} title={t(lang, 'profile.section.personal')} save={save}>
      <ReviewList
        lang={lang}
        title={t(lang, 'profile.accountDetails')}
        rows={[
          { label: t(lang, 'profile.field.name'), value: personal.name },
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
      </div>
    </SectionForm>
  );
}
