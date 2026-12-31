'use client';
// The form of the current section of the application draft (R1-14, ux §5.2, Application-form.md;
// R1-59 layout A): 1 StepCard with the 2 groups "From your profile" and "For this advertisement",
// each a FieldGrid with the span of each field from its type, and "Save and continue". A field
// that depends on an answer shows directly after its position in the configuration when the
// answer changes; no check runs while the candidate types (the check runs at "Save and continue").
// The form has the React key <section>:<version> (P13): after a save or a change in another window,
// the answers of the server replace the fields, while the notice of this hook stays. The new fields
// put the focus on the heading of the section, and the live region of the page (ApplyLive)
// announces the change.
import { checkSection, formRulesOf, type DraftView } from '@prb/application/form';
import {
  ErrorSummary,
  FieldGrid,
  FieldGridItem,
  GroupHeading,
  Notice,
  PORTAL_ROUTES,
  StepCard,
  languageHref,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import { useMemo, useState, type ReactElement, type SyntheticEvent } from 'react';
import { useDocumentTitle } from '../account/useDocumentTitle';
import { useSettleOnMount } from './ApplyLive';
import { browserDayOf } from '../../lib/browser-day';
import { sectionGroupsOf } from './display';
import { FieldControl } from './FieldControl';
import { readSectionValues } from './formValues';
import { ProfileIncompleteNotice } from './ProfileIncompleteNotice';
import { ProfileValue } from './ProfileValue';
import { spanOf } from './span';
import { answerFields, profileOf, useDraftSave, type DraftSave } from './useDraftSave';
import { useSavedShown } from './useSavedShown';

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
  step,
  total,
}: {
  lang: Lang;
  view: DraftView;
  sectionId: string;
  /** The number of the step (from 1) and the number of steps, for the head of the step card. */
  step: number;
  total: number;
}): ReactElement {
  const rules = useMemo(() => formRulesOf(view.form), [view.form]);
  const save = useDraftSave({ lang, view, sectionId, rules });
  const title = view.form.sections.find((section) => section.id === sectionId)?.title[lang] ?? '';
  useDocumentTitle([title, view.names[lang]], save.errors.length > 0, lang);
  return (
    <SectionFields
      key={`${sectionId}:${String(view.version)}`}
      lang={lang}
      view={view}
      sectionId={sectionId}
      title={title}
      step={step}
      total={total}
      rules={rules}
      save={save}
    />
  );
}

function SectionFields({
  lang,
  view,
  sectionId,
  title,
  step,
  total,
  rules,
  save,
}: {
  lang: Lang;
  view: DraftView;
  sectionId: string;
  title: string;
  step: number;
  total: number;
  rules: Rules;
  save: DraftSave;
}): ReactElement {
  const [visible, setVisible] = useState<readonly string[]>(view.visibleFields);
  // W4 (P6): after a save, the step card mounts with no saved text and gets it 100 ms later.
  const savedShown = useSavedShown(view.savedAt);
  // A save, a reload of a "changed" answer or a start: the focus goes to the heading.
  useSettleOnMount();
  const fields = view.form.fields.filter(
    (field) => field.section === sectionId && visible.includes(field.id),
  );
  // R1-93: the EWS line of a profile category EWS does not show (the category says EWS). R1-142:
  // the community of the drive is beside the category.
  const { profile: profileFields, answers } = sectionGroupsOf(fields, view);

  // The visible fields of the answers in the form now. No error shows while the candidate types.
  const onChange = (event: SyntheticEvent<HTMLFormElement>): void => {
    const values = readSectionValues(
      new FormData(event.currentTarget),
      answerFields(view, sectionId),
    );
    const checked = checkSection(
      rules,
      sectionId,
      values,
      view.values,
      profileOf(view),
      browserDayOf(view),
    );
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
      <StepCard
        lang={lang}
        id="rb-apply-section"
        title={title}
        step={step}
        total={total}
        draftSavedAt={savedShown}
        busy={save.busy}
      >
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
        <ErrorSummary
          lang={lang}
          errors={save.errors.map((error) => ({ field: error.field, message: error.message }))}
        />
        {profileFields.length === 0 ? null : (
          // The read card (R1-97): the values are texts, not boxes.
          <div className="rb-readcard">
            <GroupHeading
              lang={lang}
              title={t(lang, 'apply.group.profile')}
              editHref={languageHref(PORTAL_ROUTES.profile, lang)}
            />
            <FieldGrid>
              {profileFields.map((field) => (
                <FieldGridItem key={field.id} span={spanOf(field, view)}>
                  <ProfileValue
                    lang={lang}
                    field={field}
                    view={view}
                    error={save.errorOf(field.id)}
                  />
                </FieldGridItem>
              ))}
            </FieldGrid>
          </div>
        )}
        {answers.length === 0 ? null : (
          <>
            <GroupHeading lang={lang} title={t(lang, 'apply.group.advertisement')} />
            <FieldGrid>
              {answers.map((field) => (
                <FieldGridItem key={field.id} span={spanOf(field, view)}>
                  <FieldControl
                    lang={lang}
                    field={field}
                    view={view}
                    error={save.errorOf(field.id)}
                  />
                </FieldGridItem>
              ))}
            </FieldGrid>
          </>
        )}
      </StepCard>
    </form>
  );
}
