// The upload step of a drive that is not open (R1-15, R1-14 read-only page; R1-60, revamp §8.7):
// the checked photo and signature with their previews and the card titles, the applicant name,
// each stored declaration at the current text version as a text, a button "See the rules and
// samples" for each kind (the window only shows the rules), and the document table with no
// chooser ("Download" stays). No input.
import { DECLARATION_IDS, type DraftView } from '@prb/application/form';
import { t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { tickedOf } from './declarations';
import { DocumentTable } from './DocumentTable';
import { FilePreview } from './FilePreview';
import { cardTitleOf, declarationTextOf, type PictureKind } from './card-texts';
import { RulesButton } from './PictureCard';

const KINDS: readonly PictureKind[] = ['photo', 'signature'];

export function ReadOnlyFiles({
  lang,
  view,
  omit = [],
}: {
  lang: Lang;
  view: DraftView;
  /** The details that do not show here (R1-153: the inputs of the edit). */
  omit?: readonly string[];
}): ReactElement | null {
  const pictures = KINDS.flatMap((kind) => {
    const file = view.files.find((item) => item.slot === kind && item.state === 'checked');
    return file === undefined ? [] : [{ kind, file }];
  });
  const ticked = DECLARATION_IDS.filter((id) => tickedOf(view, id));
  if (pictures.length === 0 && ticked.length === 0 && view.documents.length === 0) return null;
  return (
    <section className="rb-panel rb-upload-readonly" aria-labelledby="rb-apply-files">
      <div className="rb-panel-head">
        <h2 id="rb-apply-files">{t(lang, 'upload.stepTitle')}</h2>
      </div>
      <div className="rb-panel-body">
        {pictures.length === 0 ? null : (
          <dl className="rb-kv rb-files">
            {pictures.map(({ kind, file }) => {
              const title = cardTitleOf(kind, lang);
              const { widthPx, heightPx } = file.limits;
              return (
                <div key={kind}>
                  <dt>{title}</dt>
                  <dd>
                    {widthPx === null || heightPx === null ? null : (
                      <FilePreview
                        lang={lang}
                        driveCode={view.driveCode}
                        slot={file.slot}
                        title={title}
                        widthPx={widthPx}
                        heightPx={heightPx}
                      />
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
        <p className="rb-upload-name">
          {t(lang, 'upload.applicantName', { name: view.applicantName })}
        </p>
        {ticked.map((id) => (
          <p key={id} className="rb-upload-ticked">
            {t(lang, 'upload.declaration.ticked', { text: declarationTextOf(id, lang) })}
          </p>
        ))}
        <div className="rb-actions">
          {KINDS.map((kind) => (
            <RulesButton key={kind} lang={lang} kind={kind} applicantName={view.applicantName} />
          ))}
        </div>
        <DocumentTable
          lang={lang}
          view={
            omit.length === 0
              ? view
              : { ...view, visibleFields: view.visibleFields.filter((id) => !omit.includes(id)) }
          }
          editable={false}
        />
      </div>
    </section>
  );
}
