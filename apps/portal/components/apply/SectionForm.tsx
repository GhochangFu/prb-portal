'use client';
// The form of the current section of the application draft (R1-14, ux §5.2, Application-form.md):
// 1 FormSection with "Save and continue". A field that depends on an answer shows directly after
// its position in the configuration when the answer changes; no check runs while the candidate
// types (the check runs at "Save and continue"). The form has the React key
// <section>:<version> (P13): after a save or a change in another window, the answers of the server
// replace the fields, while the notice of this hook stays. The new fields put the focus on the
// heading of the section, and the live region of the page (ApplyLive) announces the change.
import { checkSection, formRulesOf, type DraftView } from '@prb/application/form';
import {
  Button,
  ErrorSummary,
  FormSection,
  Notice,
  PORTAL_ROUTES,
  languageHref,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import { useMemo, useState, type ReactElement, type SyntheticEvent } from 'react';
import { useDocumentTitle } from '../account/useDocumentTitle';
import { useSettleOnMount } from './ApplyLive';
import { savedTimeOf } from './display';
import { FieldControl } from './FieldControl';
import { readSectionValues } from './formValues';
import { ProfileIncompleteNotice } from './ProfileIncompleteNotice';
import { answerFields, profileOf, useDraftSave, type DraftSave } from './useDraftSave';

type Rules = ReturnType<typeof formRulesOf>;

// The text of each notice of a save.
const NOTICE_TEXT: Record<NonNullable<DraftSave['notice']>, MessageKey> = {
  changed: 'apply.changed',
  failed: 'apply.failed',
  unavailable: 'apply.unavailable',
  too_large: 'apply.tooLarge',
};

export function SectionForm({
  lang,
  view,
  sectionId,
}: {
  lang: Lang;
  view: DraftView;
  sectionId: string;
}): ReactElement {
  const rules = useMemo(() => formRulesOf(view.form), [view.form]);
  const save = useDraftSave({ lang, view, sectionId, rules });
  const title = view.form.sections.find((section) => section.id === sectionId)?.title[lang] ?? '';
  useDocumentTitle([title, view.names[lang]], save.errors.length > 0, lang);
  return (
    <>
      {save.notice === undefined ? null : (
        // The live region of the page announces "changed"; a failed save is an alert.
        <Notice
          tone={save.notice === 'changed' ? 'warning' : 'danger'}
          announce={save.notice !== 'changed'}
        >
          {t(lang, NOTICE_TEXT[save.notice])}
        </Notice>
      )}
      {save.profileMissing === undefined ? null : (
        <ProfileIncompleteNotice lang={lang} missingSections={save.profileMissing} announce />
      )}
      <SectionFields
        key={`${sectionId}:${String(view.version)}`}
        lang={lang}
        view={view}
        sectionId={sectionId}
        title={title}
        rules={rules}
        save={save}
      />
    </>
  );
}

function SectionFields({
  lang,
  view,
  sectionId,
  title,
  rules,
  save,
}: {
  lang: Lang;
  view: DraftView;
  sectionId: string;
  title: string;
  rules: Rules;
  save: DraftSave;
}): ReactElement {
  const [visible, setVisible] = useState<readonly string[]>(view.visibleFields);
  // A save, a reload of a "changed" answer or a start: the focus goes to the heading.
  useSettleOnMount();
  const fields = view.form.fields.filter(
    (field) => field.section === sectionId && visible.includes(field.id),
  );
  const hasProfileField = fields.some((field) => view.fromProfile.includes(field.id));

  // The visible fields of the answers in the form now. No error shows while the candidate types.
  const onChange = (event: SyntheticEvent<HTMLFormElement>): void => {
    const values = readSectionValues(
      new FormData(event.currentTarget),
      answerFields(view, sectionId),
    );
    const checked = checkSection(rules, sectionId, values, view.values, profileOf(view));
    const next = checked.result.visibleFields;
    if (next.length !== visible.length || next.some((id, index) => visible[index] !== id)) {
      setVisible(next);
    }
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    save.submit(event.currentTarget);
  };

  return (
    <form
      id="rb-apply-form"
      // An error of the whole section links to the form, so the form can take the focus.
      tabIndex={-1}
      method="post"
      noValidate
      onChange={onChange}
      onSubmit={onSubmit}
      aria-busy={save.busy ? 'true' : undefined}
    >
      <ErrorSummary
        lang={lang}
        errors={save.errors.map((error) => ({ field: error.field, message: error.message }))}
      />
      <FormSection
        lang={lang}
        id="rb-apply-section"
        title={title}
        status={
          view.savedAt === null
            ? undefined
            : t(lang, 'apply.savedAt', { time: savedTimeOf(view.savedAt, lang) })
        }
        primaryLabel={t(lang, 'apply.saveContinue')}
      >
        {fields.map((field) => (
          <FieldControl
            key={field.id}
            lang={lang}
            field={field}
            view={view}
            error={save.errorOf(field.id)}
          />
        ))}
        {hasProfileField ? (
          <p>
            <Button variant="tertiary" href={languageHref(PORTAL_ROUTES.profile, lang)}>
              {t(lang, 'apply.editProfile')}
            </Button>
          </p>
        ) : null}
      </FormSection>
    </form>
  );
}
