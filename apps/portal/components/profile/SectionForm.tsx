'use client';
// The frame of 1 edit form of the profile: the error summary, the notice of a failed save, and
// the panel with the fields, Cancel and Save (ux §5.2: "Edit" opens the same fields as the
// application form). The browser does not check the fields itself (noValidate): the rules of
// @prb/profile/rules run at Save. The method is post: a Save before the script runs must not put
// the values of the fields (for example the Aadhaar number) in the URL.
import {
  ErrorSummary,
  FormSection,
  Notice,
  languageHref,
  PORTAL_ROUTES,
  t,
  type Lang,
} from '@prb/ui';
import type { ReactElement, ReactNode, SyntheticEvent } from 'react';
import type { SectionSave } from './useSectionSave';

export interface SectionFormProps {
  lang: Lang;
  title: string;
  save: SectionSave;
  /** The text of the submit button. Default: Save. */
  primaryLabel?: string | undefined;
  children: ReactNode;
}

export function SectionForm({
  lang,
  title,
  save,
  primaryLabel,
  children,
}: SectionFormProps): ReactElement {
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    save.submit(event.currentTarget);
  };
  return (
    <form method="post" noValidate onSubmit={onSubmit} aria-busy={save.busy ? 'true' : undefined}>
      <ErrorSummary lang={lang} errors={save.errors} />
      {save.notice === undefined ? null : (
        <Notice tone="danger" announce>
          {t(lang, save.notice === 'conflict' ? 'profile.conflict' : 'profile.failed')}
        </Notice>
      )}
      <FormSection
        lang={lang}
        title={title}
        backHref={`${languageHref(PORTAL_ROUTES.profile, lang)}#${save.anchor}`}
        backLabel={t(lang, 'profile.cancel')}
        primaryLabel={primaryLabel ?? t(lang, 'profile.save')}
      >
        {children}
      </FormSection>
    </form>
  );
}
