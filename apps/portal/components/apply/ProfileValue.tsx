// A value of the profile in the application form (R1-14 lead decision L4; R1-59 layout A): a
// read-only field of @prb/ui with the label and the value, not a form control, so the value is
// never sent. The candidate does not answer it here, so it has no mark (no "*" and no
// "(optional)"). The wrapper has the field ID, so a link of the error summary can move the focus
// to it. R1-152: an exam year that the profile does not have, or that the drive refuses, has a link to
// the education section.
import type { DraftView } from '@prb/application/form';
import { EXAM_YEAR_FIELDS } from '@prb/eligibility';
import { Icon, ReadOnlyField, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { sectionEditHref } from '../../lib/profile-paths';
import { LEVEL_KEYS } from '../profile/messages';
import { displayValue, profileLineText, type FieldConfig } from './display';

export function ProfileValue({
  lang,
  field,
  view,
  error,
}: {
  lang: Lang;
  field: FieldConfig;
  view: DraftView;
  /** The error text of the value after a save. */
  error?: string | undefined;
}): ReactElement {
  // R1-152: an exam year is in the view also when its field was hidden at the last save.
  const year = view.examYears?.[field.id];
  const level = EXAM_YEAR_FIELDS[field.id];
  const missing = year === null && level !== undefined;
  const value =
    typeof year === 'number'
      ? displayValue(field, year, lang)
      : missing
        ? t(lang, 'apply.examYear.missing')
        : profileLineText(field, view, lang);
  const errorId = `${field.id}-error`;
  return (
    <div id={field.id} tabIndex={-1} aria-describedby={error === undefined ? undefined : errorId}>
      <ReadOnlyField
        lang={lang}
        label={field.label[lang]}
        icon={field.type === 'date' ? 'calendar' : undefined}
        value={value}
        hint={
          missing
            ? t(lang, 'apply.examYear.add', { level: t(lang, LEVEL_KEYS[level]) })
            : field.help?.[lang]
        }
      />
      {error === undefined ? null : (
        <p className="rb-error-msg" id={errorId}>
          <Icon name="alert" />
          {error}
        </p>
      )}
      {missing || (error !== undefined && typeof year === 'number') ? (
        <p>
          <a className="rb-profile-notice-link" href={sectionEditHref(lang, 'education')}>
            {t(lang, 'apply.examYear.link')}
          </a>
        </p>
      ) : null}
    </div>
  );
}
