'use client';
// The Aadhaar form of the profile (owner decision 2: Aadhaar is optional; the page shows only the
// last 4 digits). ?edit=aadhaar: 1 field with an empty start value, because the page never has the
// full number. checkAadhaar of @prb/profile/rules runs at Save; the API checks the number again.
// ?edit=aadhaar&remove=1: the question and the button that removes the number. The input is not a
// controlled field, so no React state has the number. After a save the form clears the field. The
// form writes nothing to localStorage or sessionStorage. Layout A (R1-78): the field is in 1 cell
// of a field grid and fills it (no width).
import { checkAadhaar } from '@prb/profile/rules';
import { FieldGrid, FieldGridItem, Notice, TextField, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { textOf } from './formData';
import { SectionForm } from './SectionForm';
import { useSectionSave } from './useSectionSave';

export interface AadhaarFormProps {
  lang: Lang;
  /** R1-152: false: a save that completes the profile opens the preview. Default: true. */
  profileComplete?: boolean;
  version: number;
  /** true: the confirmation of the removal in place of the field. */
  remove: boolean;
}

const FIELD = 'aadhaar';

function clear(form: HTMLFormElement): void {
  form.reset();
}

export function AadhaarForm({
  lang,
  version,
  remove,
  profileComplete,
}: AadhaarFormProps): ReactElement {
  const save = useSectionSave({
    lang,
    profileComplete,
    section: 'aadhaar',
    check: (data) => {
      if (remove) return { ok: true, body: { version, aadhaar: null } };
      const value = textOf(data, FIELD);
      return checkAadhaar(value).ok
        ? { ok: true, body: { version, aadhaar: value } }
        : { ok: false, fields: [{ path: FIELD, code: 'invalid' }] };
    },
    onSaved: clear,
    // The status text of a removal is not the status text of a save.
    savedAs: remove ? 'aadhaarRemoved' : 'aadhaar',
  });
  // The Aadhaar number is a row of the personal details: the card has the title of the section.
  // The field adds the text "(optional)" to its label itself.
  const title = t(lang, 'profile.section.personal');
  const label = t(lang, 'profile.aadhaar.label');
  // R1-147: the copy of the profile in an application has no Aadhaar number (ProfileSnapshot).
  const changeNotice = <Notice tone="info">{t(lang, 'profile.change.aadhaar')}</Notice>;
  if (remove) {
    return (
      <SectionForm
        lang={lang}
        title={title}
        save={save}
        primaryLabel={t(lang, 'profile.aadhaar.removeConfirm')}
        changeNotice={changeNotice}
      >
        <p>{t(lang, 'profile.aadhaar.removeQuestion')}</p>
      </SectionForm>
    );
  }
  return (
    <SectionForm lang={lang} title={title} save={save} changeNotice={changeNotice}>
      <FieldGrid>
        <FieldGridItem>
          <TextField
            id={FIELD}
            name={FIELD}
            lang={lang}
            label={label}
            hint={t(lang, 'profile.aadhaar.hint')}
            inputMode="numeric"
            autoComplete="off"
            defaultValue=""
            error={save.errorOf(FIELD)}
          />
        </FieldGridItem>
      </FieldGrid>
    </SectionForm>
  );
}
