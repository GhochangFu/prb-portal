'use client';
// The frame of 1 edit form of the profile in layout A (R1-78, revamp §6.5, lead decision L3): a
// compact card in the place of the read card of the section. The head has the h2; the body has the
// error summary and the notice of a failed save at the top, then the note on the required fields
// before the fields (WCAG 3.3.2, lead review of #109), then the fields, then the notice on the
// applications (R1-147); the foot has Save (primary)
// and Cancel (planner decision P7). The browser does
// not check the fields itself (noValidate): the rules of @prb/profile/rules run at Save. The method
// is post: a Save before the script runs must not put the values of the fields (for example the
// Aadhaar number) in the URL.
import {
  Button,
  ErrorSummary,
  Notice,
  languageHref,
  PORTAL_ROUTES,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import { useId, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import type { SaveNotice, SectionSave } from './useSectionSave';

// The text of each notice of a refused save.
const NOTICE_KEYS: Readonly<Record<SaveNotice, MessageKey>> = {
  conflict: 'profile.conflict',
  failed: 'profile.failed',
  identity_locked: 'profile.identity.refused',
  drive_unavailable: 'profile.identity.unavailable',
};

export interface SectionFormProps {
  lang: Lang;
  title: string;
  save: SectionSave;
  /** The text of the submit button. Default: Save. */
  primaryLabel?: string | undefined;
  /** R1-147: what the save does to the applications, directly above the actions. */
  changeNotice: ReactNode;
  children: ReactNode;
}

export function SectionForm({
  lang,
  title,
  save,
  primaryLabel,
  changeNotice,
  children,
}: SectionFormProps): ReactElement {
  const titleId = useId();
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    save.submit(event.currentTarget);
  };
  return (
    <form method="post" noValidate onSubmit={onSubmit} aria-busy={save.busy ? 'true' : undefined}>
      <section className="rb-profile-sec rb-compact" aria-labelledby={titleId}>
        <div className="rb-profile-sec-head">
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="rb-profile-sec-body">
          <ErrorSummary lang={lang} errors={save.errors} />
          {save.notice === undefined ? null : (
            <Notice tone="danger" announce>
              {t(lang, NOTICE_KEYS[save.notice])}
            </Notice>
          )}
          <p className="rb-profile-note">{t(lang, 'field.requiredNote')}</p>
          {children}
          {changeNotice}
        </div>
        <div className="rb-profile-sec-foot">
          <div className="rb-profile-actions">
            <Button variant="primary" type="submit" busy={save.busy}>
              {primaryLabel ?? t(lang, 'profile.save')}
            </Button>
            <Button
              variant="tertiary"
              href={`${languageHref(PORTAL_ROUTES.profile, lang)}#${save.anchor}`}
            >
              {t(lang, 'profile.cancel')}
            </Button>
          </div>
        </div>
      </section>
    </form>
  );
}
