// The page of a submitted application (R1-16 planner decision P13): each URL of the application
// page shows the confirmation, the date of the details (R1-147, message 3), then the answers, the
// files and the declaration as text, with no control and no Edit link.
import type { DraftView } from '@prb/application/form';
import { Notice, formatDate, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { PREVIEW_STEP, SUBMITTED_STEP } from '../../../lib/drive-paths';
import { ApplyFrame } from '../ApplyFrame';
import { ApplyLive } from '../ApplyLive';
import { DocumentTitle } from '../DocumentTitle';
import { ReadOnlyAnswers } from '../ReadOnlyAnswers';
import { ReadOnlyFiles } from '../upload/ReadOnlyFiles';
import { declarationTextOf } from './declarationText';
import { SubmittedPanel } from './SubmittedPanel';

export function SubmittedScreen({
  lang,
  view,
  guideSteps,
}: {
  lang: Lang;
  view: DraftView;
  /** The step IDs of the guide of the drive (R1-150). */ guideSteps?:
    readonly string[] | null | undefined;
}): ReactElement {
  return (
    <ApplyFrame
      lang={lang}
      view={view}
      current={PREVIEW_STEP}
      eligibility={[]}
      guideSteps={guideSteps}
      guidePlace={SUBMITTED_STEP}
    >
      <ApplyLive>
        <DocumentTitle parts={[t(lang, 'submitted.title'), view.names[lang]]} />
        <div className="rb-submitted-page">
          <SubmittedPanel lang={lang} view={view} />
          {view.submittedAt === null ? null : (
            <Notice tone="info">
              {t(lang, view.edited === true ? 'submitted.asOnEdited' : 'submitted.asOn', {
                date: formatDate(view.submittedAt, lang),
              })}
            </Notice>
          )}
          <ReadOnlyAnswers
            lang={lang}
            view={view}
            sections={view.form.sections.map((section) => section.id)}
          />
          <ReadOnlyFiles lang={lang} view={view} />
          <section className="rb-panel" aria-labelledby="rb-apply-declaration">
            <div className="rb-panel-head">
              <h2 id="rb-apply-declaration">{t(lang, 'preview.declaration.title')}</h2>
            </div>
            <div className="rb-panel-body">
              <ol className="rb-declare-list">
                {view.declaration.items.map((item) => (
                  <li key={item.id}>
                    {declarationTextOf(lang, view.declaration, item, view.values)}
                  </li>
                ))}
              </ol>
              <dl className="rb-kv">
                <div>
                  <dt>{t(lang, 'preview.place')}</dt>
                  <dd>{view.place}</dd>
                </div>
              </dl>
            </div>
          </section>
        </div>
      </ApplyLive>
    </ApplyFrame>
  );
}
