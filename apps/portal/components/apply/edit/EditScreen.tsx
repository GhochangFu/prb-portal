// R1-22 (planner decision P22): the page /drives/<code>/apply?section=edit of a submitted
// application, in layout A: the frame of the application page (breadcrumb, the drive name as the
// only h1, the strip, the side column), then the edit panel and the values as text.
import { t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { EDIT_STEP, PREVIEW_STEP } from '../../../lib/drive-paths';
import type { EditView } from '../../../lib/edit-view';
import { ApplyFrame } from '../ApplyFrame';
import { ApplyLive } from '../ApplyLive';
import { DocumentTitle } from '../DocumentTitle';
import { EditForm } from './EditForm';

export function EditScreen({
  lang,
  edit,
  guideSteps,
}: {
  lang: Lang;
  edit: EditView;
  /** The step IDs of the guide of the drive (R1-150). */ guideSteps?:
    readonly string[] | null | undefined;
}): ReactElement {
  return (
    <ApplyFrame
      lang={lang}
      view={edit.view}
      current={PREVIEW_STEP}
      eligibility={[]}
      guideSteps={guideSteps}
      guidePlace={EDIT_STEP}
    >
      <ApplyLive>
        <DocumentTitle parts={[t(lang, 'edit.title'), edit.view.names[lang]]} />
        <EditForm lang={lang} edit={edit} />
      </ApplyLive>
    </ApplyFrame>
  );
}
