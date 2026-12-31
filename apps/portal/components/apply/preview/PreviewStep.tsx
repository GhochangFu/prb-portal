'use client';
// The preview step of the application page (R1-16, revamp §10, ux §5.2): 1 StepCard with the
// answers of each step and their Edit links, the checklist, the declaration, the place, and
// "Submit application". A refusal of the server shows a notice that takes the focus
// (div#rb-submit-notice: the Notice of @prb/ui cannot take the focus). After draft_changed and
// profile_changed the preview mounts again: the same notice shows their message, with no focus
// (the heading has it, and the live region reads the message).
import { PLACE_MAX, type DraftView } from '@prb/application/form';
import {
  Button,
  ErrorSummary,
  formatNumber,
  Icon,
  Notice,
  StepCard,
  TextField,
  t,
  type Lang,
} from '@prb/ui';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { useDocumentTitle } from '../../account/useDocumentTitle';
import { useSettleOnMount } from '../ApplyLive';
import { checklistNodeOf } from './checklistText';
import { declarationTextOf } from './declarationText';
import { DECLARATION_ID, PLACE_ID, checkboxIdOf } from './notice';
import { DraftPdfBox } from './DraftPdfBox';
import { LockNote } from './LockNote';
import { PreviewGroups } from './PreviewGroups';
import { useDraftPdf } from './useDraftPdf';
import { useSubmit } from './useSubmit';

const CHECKLIST_ID = 'preview-checklist';
const NOTICE_ID = 'rb-submit-notice';

/** The star of a required control (the markup of the RequiredMark of @prb/ui). */
function RequiredMark(): ReactElement {
  return (
    <span className="rb-req" aria-hidden="true">
      *
    </span>
  );
}

/** The error under a control (the markup of the ErrorMessage of @prb/ui). */
function ErrorText({ id, children }: { id: string; children: string }): ReactElement {
  return (
    <p className="rb-error-msg" id={id}>
      <Icon name="alert" />
      {children}
    </p>
  );
}

export function PreviewStep({
  lang,
  view,
  step,
  total,
}: {
  lang: Lang;
  view: DraftView;
  step: number;
  total: number;
}): ReactElement {
  const draft = useDraftPdf(view);
  const [place, setPlace] = useState('');
  const submit = useSubmit({
    lang,
    view,
    draftChecked: () => view.draftPdf === undefined || draft.checked(),
    onDraftOld: draft.drop,
  });
  const title = t(lang, 'apply.step.preview');
  // An error or a refusal notice: the title starts with "Error:" (ux §10 2.4.2).
  useDocumentTitle(
    [title, view.names[lang]],
    submit.errors.length > 0 || submit.notice !== undefined || submit.carried !== undefined,
    lang,
  );
  // After a save or an Edit link that comes here, the focus goes to the heading. After
  // draft_changed or profile_changed the message also shows in the notice (submit.carried).
  useSettleOnMount(undefined, submit.carry);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const noticeRef = useRef<HTMLDivElement>(null);
  const notice = submit.notice;
  const noticeText = notice?.text ?? submit.carried;
  useEffect(() => {
    if (notice !== undefined) noticeRef.current?.focus();
  }, [notice]);

  const checklistError = submit.errorOf('checklist');
  const declarationError = submit.errorOf('declaration');
  const lead = `${CHECKLIST_ID}-lead`;
  const checklistErrorId = `${CHECKLIST_ID}-error`;
  const declarationErrorId = `${DECLARATION_ID}-error`;
  const declarationListId = `${DECLARATION_ID}-list`;
  /** A box is invalid after a checklist error when it is not ticked or the server named it. */
  const invalid = (id: string): boolean =>
    checklistError !== undefined && (!ticked.has(id) || submit.checklistItems.includes(id));

  const toggle = (id: string): void => {
    setTicked((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    submit.submit(event.currentTarget);
  };

  return (
    <form
      id="rb-apply-form"
      tabIndex={-1}
      method="post"
      noValidate
      onSubmit={onSubmit}
      onInput={(event) => {
        const target = event.target as HTMLInputElement;
        if (target.id !== PLACE_ID) return;
        setPlace(target.value);
        draft.placeIs(target.value);
      }}
      aria-busy={submit.busy ? 'true' : undefined}
    >
      <StepCard
        lang={lang}
        id="rb-apply-section"
        title={title}
        step={step}
        total={total}
        foot={false}
      >
        {noticeText === undefined ? null : (
          // The box takes the focus, and a screen reader reads it then: the notice has no live
          // role, so it is read 1 time (a11y review nit 6). The carried message takes no focus:
          // the live region reads it.
          <div id={NOTICE_ID} className="rb-notice-wrap" tabIndex={-1} ref={noticeRef}>
            <Notice tone="danger">
              <p>{noticeText}</p>
              {notice === undefined || notice.links.length === 0 ? null : (
                <ul>
                  {notice.links.map((link) => (
                    <li key={link.href}>
                      <a href={link.href}>{link.text}</a>
                    </li>
                  ))}
                </ul>
              )}
            </Notice>
          </div>
        )}
        <ErrorSummary lang={lang} errors={submit.errors} />
        <div className="rb-preview">
          <div className="rb-preview-cols">
            <div className="rb-preview-answers">
              <PreviewGroups lang={lang} view={view} edit />
            </div>
            <div className="rb-preview-confirm">
              <fieldset
                className="rb-fieldset"
                id={CHECKLIST_ID}
                aria-describedby={
                  checklistError === undefined ? lead : `${lead} ${checklistErrorId}`
                }
              >
                <legend className="rb-legend">
                  {t(lang, 'preview.checklist.legend')}
                  <RequiredMark />
                </legend>
                {checklistError === undefined ? null : (
                  <ErrorText id={checklistErrorId}>{checklistError}</ErrorText>
                )}
                <p className="rb-hint" id={lead}>
                  {t(lang, 'preview.checklist.lead')}
                </p>
                <div className="rb-choices">
                  {view.checklist.map((item) => (
                    <label key={item.id} className="rb-choice">
                      <input
                        type="checkbox"
                        name="checklist"
                        value={item.id}
                        id={checkboxIdOf(item.id)}
                        checked={ticked.has(item.id)}
                        onChange={() => {
                          toggle(item.id);
                        }}
                        aria-invalid={invalid(item.id) ? 'true' : undefined}
                        aria-describedby={invalid(item.id) ? checklistErrorId : undefined}
                      />
                      <span>{checklistNodeOf(lang, view, item)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <h3>{t(lang, 'preview.declaration.title')}</h3>
              <ol className="rb-declare-list" id={declarationListId}>
                {view.declaration.items.map((item) => (
                  <li key={item.id}>
                    {declarationTextOf(lang, view.declaration, item, view.values)}
                  </li>
                ))}
              </ol>
              <div className="rb-choices">
                <label className="rb-choice">
                  <input
                    type="checkbox"
                    name="declaration"
                    id={DECLARATION_ID}
                    aria-invalid={declarationError === undefined ? undefined : 'true'}
                    aria-describedby={
                      declarationError === undefined
                        ? declarationListId
                        : `${declarationListId} ${declarationErrorId}`
                    }
                  />
                  <span>
                    {t(lang, 'preview.declaration.agree')}
                    <RequiredMark />
                  </span>
                </label>
                {declarationError === undefined ? null : (
                  <ErrorText id={declarationErrorId}>{declarationError}</ErrorText>
                )}
              </div>
              <TextField
                id={PLACE_ID}
                name="place"
                lang={lang}
                label={t(lang, 'preview.place')}
                hint={t(lang, 'apply.hint.length', { max: formatNumber(PLACE_MAX, lang) })}
                required
                // No native maxLength: it counts UTF-16 units before NFC. useSubmit checks the place
                // with parsePlace, as the server (50 code points after NFC).
                autoComplete="off"
                error={submit.errorOf('place')}
              />
              {view.draftPdf === undefined ? null : (
                <DraftPdfBox
                  lang={lang}
                  pdf={draft}
                  error={draft.ticked ? undefined : submit.errorOf('draft')}
                  busy={submit.busy}
                  onAsk={() => {
                    void submit.askDraft(place).then((made) => {
                      if (made !== undefined) draft.start(made, place);
                    });
                  }}
                />
              )}
              <LockNote lang={lang} view={view} />
              {/* R1-160: the button is below the last thing to do, not below the long list. */}
              <div className="rb-preview-submit">
                <Button variant="primary" type="submit" block busy={submit.busy}>
                  {t(lang, 'preview.submit')}
                </Button>
                <p className="rb-stepcard-note">{t(lang, 'field.requiredNote')}</p>
              </div>
            </div>
          </div>
        </div>
      </StepCard>
    </form>
  );
}
