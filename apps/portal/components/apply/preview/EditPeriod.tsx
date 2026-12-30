// The period in which the candidate can change some answers after the submit: the first and the last
// moment, the number of edits (`maxEdits`) and the names of the fields. The preview page (R1-97,
// owner answer Q10) and the page "Application submitted" (R1-121) show it.
import type { DraftEditWindow, DraftView } from '@prb/application/form';
import { formatDateTime, formatNumber, t, type Lang, type MessageKey } from '@prb/ui';
import type { ReactElement } from 'react';
import { DateMark, withParts } from '../../dashboard/texts';
import { keepTogether, ruleText } from '../../home/texts';

export function EditPeriod({
  lang,
  view,
  edit,
  keys,
}: {
  lang: Lang;
  view: DraftView;
  edit: DraftEditWindow;
  /** The text for 1 edit and for more edits, with {from}, {to} and {count}. */
  keys: { one: MessageKey; many: MessageKey };
}): ReactElement {
  // On a narrow screen with large text a line can end only between the date and the time.
  const dateOf = (at: string): ReactElement => (
    <DateMark at={at}>{ruleText(formatDateTime(at, lang))}</DateMark>
  );
  const text = t(lang, edit.maxEdits === 1 ? keys.one : keys.many);
  // No replacement of a date here: it is an element.
  const counted = text.replace('{count}', formatNumber(edit.maxEdits, lang));
  // R1-153: `edit.fields` also has the details that do not show now.
  const fields = view.form.fields
    .filter(({ id }) => edit.fields.includes(id) && view.visibleFields.includes(id))
    .map((field) => field.label[lang]);
  return (
    <>
      <p>
        {withParts(keepTogether(counted), {
          from: dateOf(edit.opensAt),
          to: dateOf(edit.closesAt),
        })}
      </p>
      <p>{t(lang, 'preview.lockEdit.fields', { fields: fields.join(', ') })}</p>
    </>
  );
}
