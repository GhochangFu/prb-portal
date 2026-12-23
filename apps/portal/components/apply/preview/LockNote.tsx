// The last text of the preview: what the candidate can change after the submit (R1-97, owner answer
// Q10). A drive with no edit window, or with no field that this candidate can change, keeps the
// text of R1-16. Else: the first and the last moment, the number of edits that the server permits
// (`maxEdits`), and the names of the fields.
import type { DraftView } from '@prb/application/form';
import { Notice, formatDateTime, formatNumber, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { DateMark, withParts } from '../../dashboard/texts';
import { keepTogether, ruleText } from '../../home/texts';

export function LockNote({ lang, view }: { lang: Lang; view: DraftView }): ReactElement {
  const edit = view.editWindow;
  if (edit === null) {
    return (
      <div className="rb-preview-lock">
        <Notice tone="info">
          <p>{t(lang, 'preview.lockNote')}</p>
        </Notice>
      </div>
    );
  }
  // On a narrow screen with large text a line can end only between the date and the time.
  const dateOf = (at: string): ReactElement => (
    <DateMark at={at}>{ruleText(formatDateTime(at, lang))}</DateMark>
  );
  const text = t(lang, edit.maxEdits === 1 ? 'preview.lockEdit.one' : 'preview.lockEdit.many');
  // No replacement of a date here: it is an element.
  const counted = text.replace('{count}', formatNumber(edit.maxEdits, lang));
  const fields = view.form.fields
    .filter((field) => edit.fields.includes(field.id))
    .map((field) => field.label[lang]);
  return (
    <div className="rb-preview-lock">
      <Notice tone="info">
        <p>
          {withParts(keepTogether(counted), {
            from: dateOf(edit.opensAt),
            to: dateOf(edit.closesAt),
          })}
        </p>
        <p>{t(lang, 'preview.lockEdit.fields', { fields: fields.join(', ') })}</p>
      </Notice>
    </div>
  );
}
