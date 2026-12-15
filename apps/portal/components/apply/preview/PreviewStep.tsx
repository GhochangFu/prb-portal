'use client';
// The preview step of the application page (R1-16, revamp §10, ux §5.2): 1 StepCard with the
// answers of each step and their Edit links, the checklist, the declaration, the place, and
// "Submit application". A refusal of the server shows a notice that takes the focus
// (div#rb-submit-notice: the Notice of @prb/ui cannot take the focus).
import { PLACE_MAX, type DraftView } from '@prb/application/form';
import { ErrorSummary, Icon, Notice, StepCard, TextField, t, type Lang } from '@prb/ui';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { useDocumentTitle } from '../../account/useDocumentTitle';
import { useSettleOnMount } from '../ApplyLive';
import { checklistTextOf } from './checklistText';
import { declarationTextOf } from './declarationText';
import { DECLARATION_ID, PLACE_ID, checkboxIdOf } from './notice';
import { PreviewGroups } from './PreviewGroups';
import { useSubmit } from './useSubmit';

const CHECKLIST_ID = 'preview-checklist';
const NOTICE_ID = 'rb-submit-notice';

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
  const submit = useSubmit({ lang, view });
  const title = t(lang, 'apply.step.preview');
  useDocumentTitle([title, view.names[lang]], submit.errors.length > 0, lang);
  // After a save or an Edit link that comes here, the focus goes to the heading.
  useSettleOnMount();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const noticeRef = useRef<HTMLDivElement>(null);
  const notice = submit.notice;
  useEffect(() => {
    if (notice !== undefined) noticeRef.current?.focus();
  }, [notice]);

  const checklistError = submit.errorOf('checklist');
  const declarationError = submit.errorOf('declaration');
  const lead = `${CHECKLIST_ID}-lead`;
  const checklistErrorId = `${CHECKLIST_ID}-error`;
  const declarationErrorId = `${DECLARATION_ID}-error`;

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
      aria-busy={submit.busy ? 'true' : undefined}
    >
      <StepCard
        lang={lang}
        id="rb-apply-section"
        title={title}
        step={step}
        total={total}
        primaryLabel={t(lang, 'preview.submit')}
        busy={submit.busy}
      >
        {notice === undefined ? null : (
          <div id={NOTICE_ID} tabIndex={-1} ref={noticeRef}>
            <Notice tone="danger" announce>
              <p>{notice.text}</p>
              {notice.links.length === 0 ? null : (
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
        <PreviewGroups lang={lang} view={view} edit />
        <fieldset
          className="rb-fieldset"
          id={CHECKLIST_ID}
          aria-describedby={checklistError === undefined ? lead : `${lead} ${checklistErrorId}`}
        >
          <legend className="rb-legend">{t(lang, 'preview.checklist.legend')}</legend>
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
                  aria-invalid={
                    checklistError !== undefined && !ticked.has(item.id) ? 'true' : undefined
                  }
                />
                <span>{checklistTextOf(lang, view, item)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <h3>{t(lang, 'preview.declaration.title')}</h3>
        <ol className="rb-declare-list">
          {view.declaration.items.map((item) => (
            <li key={item.id}>{declarationTextOf(lang, view.declaration, item)}</li>
          ))}
        </ol>
        <div className="rb-choices">
          <label className="rb-choice">
            <input
              type="checkbox"
              name="declaration"
              id={DECLARATION_ID}
              aria-invalid={declarationError === undefined ? undefined : 'true'}
              aria-describedby={declarationError === undefined ? undefined : declarationErrorId}
            />
            <span>{t(lang, 'preview.declaration.agree')}</span>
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
          required
          maxLength={PLACE_MAX}
          autoComplete="off"
          error={submit.errorOf('place')}
        />
        <p>{t(lang, 'preview.lockNote')}</p>
      </StepCard>
    </form>
  );
}
