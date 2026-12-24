// The last text of the preview: what the candidate can change after the submit (R1-97, owner answer
// Q10). A drive with no edit window, or with no field that this candidate can change, keeps the
// text of R1-16. Else: the period of the edit (EditPeriod).
import type { DraftView } from '@prb/application/form';
import { Notice, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { EditPeriod } from './EditPeriod';

const KEYS = { one: 'preview.lockEdit.one', many: 'preview.lockEdit.many' } as const;

export function LockNote({ lang, view }: { lang: Lang; view: DraftView }): ReactElement {
  const edit = view.editWindow;
  return (
    <div className="rb-preview-lock">
      <Notice tone="info">
        {edit === null ? (
          <p>{t(lang, 'preview.lockNote')}</p>
        ) : (
          <EditPeriod lang={lang} view={view} edit={edit} keys={KEYS} />
        )}
      </Notice>
    </div>
  );
}
