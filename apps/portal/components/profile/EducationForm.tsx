'use client';
// The edit form of the education list: the stored items, "Add a qualification" (up to the limit
// of the rules) and "Remove" on each item. Each item has the level, the board, the year and the
// roll number (optional), then the percentage of marks and the grade (R1-61: 1 of the 2 is
// needed). Layout A (R1-78): each item is 1 block with its legend and 1 field grid; the board
// spans 2 columns, and the Remove button is in the cell after the grade (planner decision P10).
import {
  EDUCATION_LEVELS,
  LIMITS,
  checkEducation,
  istYearOf,
  type EducationItem,
} from '@prb/profile/rules';
import {
  Button,
  FieldGrid,
  FieldGridItem,
  SelectField,
  TextField,
  formatNumber,
  t,
  type Lang,
} from '@prb/ui';
import { useState, type ReactElement } from 'react';
import { textOf } from './formData';
import { NO_APPLICATIONS, type ProfileApplications } from './applications';
import { ChangeNotice } from './ChangeNotice';
import { marksOf } from './marks';
import { LEVEL_KEYS } from './messages';
import { SectionForm } from './SectionForm';
import { useSectionSave } from './useSectionSave';

export interface EducationFormProps {
  lang: Lang;
  /** R1-152: false: a save that completes the profile opens the preview. Default: true. */
  profileComplete?: boolean;
  version: number;
  items: readonly EducationItem[];
  /** R1-147: the candidate's own applications for the notice. null: the list did not load. */
  applications?: ProfileApplications | null;
}

// The year as a number. A text that is not a whole number gives 0, which the rule refuses.
function yearOf(text: string): number {
  const year = Number(text.trim());
  return Number.isInteger(year) ? year : 0;
}

export function EducationForm({
  lang,
  profileComplete,
  version,
  items,
  applications = NO_APPLICATIONS,
}: EducationFormProps): ReactElement {
  // Each row has a key that does not change, so that React keeps the values of the other rows
  // when a row is removed.
  const [rows, setRows] = useState<{ key: number; item: EducationItem | undefined }[]>(() =>
    items.map((item, index) => ({ key: index, item })),
  );
  const [nextKey, setNextKey] = useState(items.length);

  const save = useSectionSave({
    lang,
    profileComplete,
    section: 'education',
    check: (data) => {
      const values = rows.map((_, index) => {
        const roll = textOf(data, `items.${String(index)}.rollNumber`);
        const marks = marksOf(textOf(data, `items.${String(index)}.marks`));
        const grade = textOf(data, `items.${String(index)}.grade`);
        return {
          level: textOf(data, `items.${String(index)}.level`),
          board: textOf(data, `items.${String(index)}.board`),
          year: yearOf(textOf(data, `items.${String(index)}.year`)),
          rollNumber: roll === '' ? null : roll,
          // A text that is not a number: NaN, which the rule refuses with marks_out_of_range.
          marks: marks === 'invalid' ? Number.NaN : marks,
          grade: grade === '' ? null : grade,
        };
      });
      const checked = checkEducation(values, istYearOf(new Date()));
      return checked.ok ? { ok: true, body: { version, items: values } } : checked;
    },
  });

  // The ids of the fields come from the row numbers, so a change of the rows clears the errors.
  const add = (): void => {
    save.clearErrors();
    setRows([...rows, { key: nextKey, item: undefined }]);
    setNextKey(nextKey + 1);
  };

  return (
    <SectionForm
      lang={lang}
      title={t(lang, 'profile.section.education')}
      save={save}
      changeNotice={<ChangeNotice lang={lang} applications={applications} />}
    >
      {rows.map(({ key, item }, index) => {
        const id = `items-${String(index)}`;
        const name = `items.${String(index)}`;
        const legend = t(lang, 'profile.education.item', { n: formatNumber(index + 1, lang) });
        return (
          <fieldset key={key} className="rb-fieldset rb-profile-block">
            <legend className="rb-legend">{legend}</legend>
            <FieldGrid>
              {/* R1-141: marks and grade have no "(optional)", because 1 of the 2 is needed. */}
              <FieldGridItem span={3}>
                <p className="rb-hint" id={`${id}-oneof`}>
                  {t(lang, 'profile.error.marks.required')}
                </p>
              </FieldGridItem>
              <FieldGridItem>
                <SelectField
                  id={`${id}-level`}
                  name={`${name}.level`}
                  lang={lang}
                  required
                  label={t(lang, 'profile.field.level')}
                  placeholder={t(lang, 'profile.select.level')}
                  options={EDUCATION_LEVELS.map((value) => ({
                    value,
                    label: t(lang, LEVEL_KEYS[value]),
                  }))}
                  defaultValue={item?.level ?? ''}
                  error={save.errorOf(`${id}-level`)}
                />
              </FieldGridItem>
              <FieldGridItem span={2}>
                <TextField
                  id={`${id}-board`}
                  name={`${name}.board`}
                  lang={lang}
                  required
                  label={t(lang, 'profile.field.board')}
                  defaultValue={item?.board ?? ''}
                  error={save.errorOf(`${id}-board`)}
                />
              </FieldGridItem>
              <FieldGridItem>
                <TextField
                  id={`${id}-year`}
                  name={`${name}.year`}
                  lang={lang}
                  required
                  inputMode="numeric"
                  label={t(lang, 'field.year')}
                  defaultValue={item === undefined ? '' : String(item.year)}
                  error={save.errorOf(`${id}-year`)}
                />
              </FieldGridItem>
              <FieldGridItem>
                <TextField
                  id={`${id}-rollNumber`}
                  name={`${name}.rollNumber`}
                  lang={lang}
                  label={t(lang, 'profile.field.rollNumber')}
                  defaultValue={item?.rollNumber ?? ''}
                  error={save.errorOf(`${id}-rollNumber`)}
                />
              </FieldGridItem>
              <FieldGridItem>
                <TextField
                  id={`${id}-marks`}
                  name={`${name}.marks`}
                  lang={lang}
                  inputMode="decimal"
                  oneOf
                  describedBy={`${id}-oneof`}
                  label={t(lang, 'profile.field.marks')}
                  defaultValue={
                    item?.marks === null || item === undefined ? '' : String(item.marks)
                  }
                  error={save.errorOf(`${id}-marks`)}
                />
              </FieldGridItem>
              <FieldGridItem>
                <TextField
                  id={`${id}-grade`}
                  name={`${name}.grade`}
                  lang={lang}
                  maxLength={LIMITS.grade}
                  oneOf
                  describedBy={`${id}-oneof`}
                  label={t(lang, 'profile.field.grade')}
                  defaultValue={item?.grade ?? ''}
                  error={save.errorOf(`${id}-grade`)}
                />
              </FieldGridItem>
              <div className="rb-span-1 rb-profile-cellaction">
                <Button
                  variant="tertiary"
                  onClick={() => {
                    save.clearErrors();
                    setRows(rows.filter((row) => row.key !== key));
                  }}
                >
                  {t(lang, 'upload.remove')}
                  <span className="rb-sr"> {legend}</span>
                </Button>
              </div>
            </FieldGrid>
          </fieldset>
        );
      })}
      {rows.length < LIMITS.items ? (
        <p>
          <Button variant="secondary" onClick={add}>
            {t(lang, 'profile.education.add')}
          </Button>
        </p>
      ) : null}
    </SectionForm>
  );
}
