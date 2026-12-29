'use client';
// The edit form of the personal details in layout A (R1-78, revamp §6.5). The name and the date of
// birth come from the account (R1-06) and show as 2 read-only values under a group heading, with
// no input (planner decision P11); the name hint is the hint of its value. The fields are in 1
// field grid in the order of main: the 2 names span 2 columns, the others 1; Gender starts a row
// (P4). The husband's name shows only with the status married,
// and the text of the religion only with the religion other (R1-61 P17): a hidden field is not
// mounted, and personalBodyOf does not send its value. R1-93 (owner answer Q7 b): the state of
// permanent residence and its confirmation come first, in their own field grid, with a warning;
// after the save the state is a read-only value.
import type { MasterView } from '@prb/profile';
import {
  CATEGORIES,
  GENDERS,
  LIMITS,
  MARITAL_STATUSES,
  OBC_CATEGORY,
  OBC_COMMUNITIES,
  OTHER_STATE_CATEGORY,
  RELIGIONS,
  checkPersonal,
  isOtherState,
} from '@prb/profile/rules';
import {
  FieldGrid,
  FieldGridItem,
  GroupHeading,
  Identifier,
  Notice,
  ReadOnlyField,
  SelectField,
  TextField,
  formatDate,
  t,
  type Lang,
} from '@prb/ui';
import { useState, type ReactElement } from 'react';
import { NO_APPLICATIONS, type ProfileApplications } from './applications';
import { ChangeNotice } from './ChangeNotice';
import { CATEGORY_KEYS, GENDER_KEYS, MARITAL_STATUS_KEYS, RELIGION_KEYS } from './messages';
import { personalBodyOf } from './personalBody';
import { ResidenceStateFields, STATE_FIELD } from './ResidenceStateFields';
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
    /** Not shown and not sent (R1-141): a drive asks the community in its own form. */
    community?: string | null;
    /** R1-142: the code of the OBC community. */
    obcCommunity?: string | null;
  };
  /** R1-93 (owner answer Q7 b): the locked state of permanent residence; null: no state yet.
   *  Another state locks the category to UR. */
  permanentState?: MasterView | null;
  /** The candidate's own applications: for the notice (R1-147), and for the warning at a change of the
   *  category (R1-142). null: the list did not load, so the 2 texts show with no names. */
  applications?: ProfileApplications | null;
}

export function PersonalForm({
  lang,
  version,
  personal,
  permanentState = null,
  applications = NO_APPLICATIONS,
}: PersonalFormProps): ReactElement {
  const submitted = applications === null ? null : applications.submitted;
  const locked = permanentState?.code ?? null;
  // The state that the candidate selects (no locked state); '' for no state.
  const [chosen, setChosen] = useState('');
  // R1-93: another state permits only UR. The category is a read-only value and a hidden input, so
  // the body always has UR.
  const urOnly = isOtherState(locked ?? (chosen === '' ? null : chosen));
  const [category, setCategory] = useState(personal.category ?? '');
  // R1-142: the category that the save sends (another state always sends UR).
  const shownCategory = urOnly ? OTHER_STATE_CATEGORY : category;
  const warnSubmitted =
    personal.category !== null &&
    shownCategory !== '' &&
    shownCategory !== personal.category &&
    (submitted === null || submitted.length > 0);
  const [maritalStatus, setMaritalStatus] = useState(personal.maritalStatus ?? '');
  const [religion, setReligion] = useState(personal.religion ?? '');
  const save = useSectionSave({
    lang,
    section: 'personal',
    check: (data) => {
      const body = personalBodyOf(data, version);
      const checked = checkPersonal(body, { permanentStateCode: locked });
      // The form asks the state when there is no locked state (the API does not need it).
      const noState =
        locked === null && (body.permanentStateCode ?? null) === null
          ? [{ path: STATE_FIELD, code: 'required' as const }]
          : [];
      if (checked.ok && noState.length === 0) return { ok: true, body };
      return { ok: false, fields: [...noState, ...(checked.ok ? [] : checked.fields)] };
    },
  });
  // The names of the religions are English on the Bengali page too.
  const english = lang === 'bn' ? 'en' : undefined;
  return (
    <SectionForm
      lang={lang}
      title={t(lang, 'profile.section.personal')}
      save={save}
      changeNotice={<ChangeNotice lang={lang} applications={applications} />}
    >
      <GroupHeading lang={lang} title={t(lang, 'profile.accountDetails')} />
      <FieldGrid>
        <FieldGridItem>
          <ReadOnlyField
            lang={lang}
            label={t(lang, 'profile.field.name')}
            icon="user"
            value={personal.name}
            hint={t(lang, 'profile.hint.name')}
          />
        </FieldGridItem>
        <FieldGridItem>
          <ReadOnlyField
            lang={lang}
            label={t(lang, 'profile.field.dateOfBirth')}
            icon="calendar"
            value={formatDate(personal.dateOfBirth, lang)}
          />
        </FieldGridItem>
      </FieldGrid>
      <ResidenceStateFields
        lang={lang}
        locked={permanentState}
        errorOf={save.errorOf}
        onStateChange={setChosen}
      />
      <FieldGrid>
        <FieldGridItem span={2}>
          <TextField
            id="fatherName"
            name="fatherName"
            icon="user"
            lang={lang}
            required
            label={t(lang, 'profile.field.fatherName')}
            defaultValue={personal.fatherName ?? ''}
            error={save.errorOf('fatherName')}
          />
        </FieldGridItem>
        <FieldGridItem span={2}>
          <TextField
            id="motherName"
            name="motherName"
            icon="user"
            lang={lang}
            required
            label={t(lang, 'profile.field.motherName')}
            defaultValue={personal.motherName ?? ''}
            error={save.errorOf('motherName')}
          />
        </FieldGridItem>
        {/* The cell of FieldGridItem with the row start of P4 (rb-profile-rowstart). */}
        <div className="rb-span-1 rb-profile-rowstart">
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
        </div>
        <FieldGridItem>
          {urOnly ? (
            <div id="category" tabIndex={-1}>
              <input type="hidden" name="category" value={OTHER_STATE_CATEGORY} />
              <ReadOnlyField
                lang={lang}
                label={t(lang, 'frame.category')}
                value={t(lang, CATEGORY_KEYS[OTHER_STATE_CATEGORY])}
                hint={t(lang, 'profile.hint.categoryOtherState')}
              />
            </div>
          ) : (
            <SelectField
              id="category"
              name="category"
              lang={lang}
              required
              label={t(lang, 'frame.category')}
              placeholder={t(lang, 'profile.select.category')}
              options={CATEGORIES.map((value) => ({ value, label: t(lang, CATEGORY_KEYS[value]) }))}
              defaultValue={category}
              error={save.errorOf('category')}
              onValueChange={setCategory}
            />
          )}
        </FieldGridItem>
        {shownCategory === OBC_CATEGORY ? (
          <FieldGridItem>
            <SelectField
              id="obcCommunity"
              name="obcCommunity"
              lang={lang}
              required
              label={t(lang, 'profile.field.obcCommunity')}
              hint={t(lang, 'profile.hint.obcCommunity')}
              hintBelow
              placeholder={t(lang, 'profile.select.obcCommunity')}
              options={OBC_COMMUNITIES.map((item) => ({
                value: item.code,
                label: item.name,
                lang: english,
              }))}
              defaultValue={personal.obcCommunity ?? ''}
              error={save.errorOf('obcCommunity')}
            />
          </FieldGridItem>
        ) : null}
        {warnSubmitted ? (
          <FieldGridItem span={3}>
            <Notice tone="warning" announce>
              <p>{t(lang, 'profile.warning.submitted')}</p>
              {submitted === null ? null : (
                <ul>
                  {submitted.map((item) => (
                    <li key={item.applicationNo}>
                      {item.name}: <Identifier>{item.applicationNo}</Identifier>
                    </li>
                  ))}
                </ul>
              )}
            </Notice>
          </FieldGridItem>
        ) : null}
        <FieldGridItem>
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
        </FieldGridItem>
        {maritalStatus === 'married' ? (
          <FieldGridItem>
            <TextField
              id="husbandName"
              name="husbandName"
              icon="user"
              lang={lang}
              maxLength={LIMITS.husbandName}
              label={t(lang, 'profile.field.husbandName')}
              defaultValue={personal.husbandName ?? ''}
              error={save.errorOf('husbandName')}
            />
          </FieldGridItem>
        ) : null}
        <FieldGridItem>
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
        </FieldGridItem>
        {religion === 'other' ? (
          <FieldGridItem>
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
          </FieldGridItem>
        ) : null}
      </FieldGrid>
    </SectionForm>
  );
}
