// The status text after a save (R1-147, owner decision of 2026-12-29, message 2): the saved text, then
// 1 short text that the submitted applications did not change. With no submitted application, and
// when the list did not load, only the saved text.
import { Identifier, formatNumber, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ProfileApplications } from './applications';

export interface SavedTextProps {
  lang: Lang;
  /** The text of the save, for example "Personal details saved." */
  text: string;
  /** null: the list did not load. */
  applications: ProfileApplications | null;
}

export function SavedText({ lang, text, applications }: SavedTextProps): ReactElement {
  const submitted = applications?.submitted ?? [];
  const [first] = submitted;
  if (first === undefined) return <>{text}</>;
  if (submitted.length > 1) {
    const count = formatNumber(submitted.length, lang);
    return (
      <>
        {text} {t(lang, 'profile.savedKept.many', { count })}
      </>
    );
  }
  const [before = '', after = ''] = t(lang, 'profile.savedKept.one').split('{number}');
  return (
    <>
      {text} {before}
      <Identifier>{first.applicationNo}</Identifier>
      {after}
    </>
  );
}
