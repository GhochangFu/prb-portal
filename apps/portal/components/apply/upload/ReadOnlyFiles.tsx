// The checked files of a drive that is not open (R1-15, R1-14 read-only page): the preview of the
// photo and the signature, the size of a document. No input and no button.
import type { DraftView } from '@prb/application/form';
import { formatFileSize, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { FilePreview } from './FilePreview';
import { kindOf } from './slot';

export function ReadOnlyFiles({
  lang,
  view,
}: {
  lang: Lang;
  view: DraftView;
}): ReactElement | null {
  const files = view.files.filter((file) => file.state === 'checked');
  if (files.length === 0) return null;
  return (
    <section className="rb-panel" aria-labelledby="rb-apply-files">
      <div className="rb-panel-head">
        <h2 id="rb-apply-files">{t(lang, 'upload.stepTitle')}</h2>
      </div>
      <div className="rb-panel-body">
        <dl className="rb-kv rb-files">
          {files.map((file) => {
            const title = file.label[lang];
            const { widthPx, heightPx } = file.limits;
            const picture =
              kindOf(file.slot) !== 'document' && widthPx !== null && heightPx !== null;
            return (
              <div key={file.slot}>
                <dt>{title}</dt>
                <dd>
                  {picture ? (
                    <FilePreview
                      lang={lang}
                      driveCode={view.driveCode}
                      slot={file.slot}
                      title={title}
                      widthPx={widthPx}
                      heightPx={heightPx}
                    />
                  ) : (
                    formatFileSize(file.sizeBytes ?? 0, lang)
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}
