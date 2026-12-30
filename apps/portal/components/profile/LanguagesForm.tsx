'use client';
// The edit form of the languages: 1 group for each language of the rules, with "Read, write and
// speak" and "No". A language with no choice is not in the list. Layout A (R1-78): 1 field grid
// with 1 cell for each group.
import { ABILITIES, LANGUAGES, checkLanguages, type LanguageItem } from '@prb/profile/rules';
import { ChoiceGroup, FieldGrid, FieldGridItem, t, type Lang } from '@prb/ui';
import { useRef, type ReactElement } from 'react';
import { NO_APPLICATIONS, type ProfileApplications } from './applications';
import { ChangeNotice } from './ChangeNotice';
import { textOf } from './formData';
import { ABILITY_KEYS, LANGUAGE_KEYS } from './messages';
import { SectionForm } from './SectionForm';
import { useSectionSave } from './useSectionSave';

export interface LanguagesFormProps {
  lang: Lang;
  /** R1-152: false: a save that completes the profile opens the preview. Default: true. */
  profileComplete?: boolean;
  version: number;
  items: readonly LanguageItem[];
  /** R1-147: the candidate's own applications for the notice. null: the list did not load. */
  applications?: ProfileApplications | null;
}

// The name of the radio group of a language; the first radio has this id.
function groupOf(language: string): string {
  return `ability-${language}`;
}

export function LanguagesForm({
  lang,
  profileComplete,
  version,
  items,
  applications = NO_APPLICATIONS,
}: LanguagesFormProps): ReactElement {
  // The languages of the last body, in the order of its items: an error path items.<n>.<field>
  // goes to the group of the item n.
  const sent = useRef<readonly string[]>([]);
  const save = useSectionSave({
    lang,
    profileComplete,
    section: 'languages',
    check: (data) => {
      const values = LANGUAGES.map((language) => ({
        language,
        ability: textOf(data, groupOf(language)),
      })).filter((item) => item.ability !== '');
      sent.current = values.map((item) => item.language);
      const checked = checkLanguages(values);
      return checked.ok ? { ok: true, body: { version, items: values } } : checked;
    },
    fieldOf: (path) => {
      const index = Number(path.split('.')[1]);
      return groupOf(sent.current[index] ?? LANGUAGES[0]);
    },
  });
  const stored = new Map(items.map((item) => [item.language, item.ability]));
  return (
    <SectionForm
      lang={lang}
      title={t(lang, 'shell.language')}
      save={save}
      changeNotice={<ChangeNotice lang={lang} applications={applications} />}
    >
      <FieldGrid>
        {LANGUAGES.map((language) => {
          const ability = stored.get(language);
          return (
            <FieldGridItem key={language}>
              <ChoiceGroup
                type="radio"
                inline
                name={groupOf(language)}
                lang={lang}
                legend={t(lang, LANGUAGE_KEYS[language])}
                options={ABILITIES.map((value) => ({ value, label: t(lang, ABILITY_KEYS[value]) }))}
                defaultValues={ability === undefined ? [] : [ability]}
                error={save.errorOf(groupOf(language))}
              />
            </FieldGridItem>
          );
        })}
      </FieldGrid>
    </SectionForm>
  );
}
