// The read-out of the religion (R1-61 P17), shared by the profile page and the preview. The name of
// the list is English on the Bengali page too; the text of the candidate keeps the page language.
import { t, type Lang } from '@prb/ui';
import type { ReactNode } from 'react';

/**
 * `name` is the name of the religion in the list. The text after "other" shows only with the
 * religion `other` and a text.
 */
export function religionRead(
  lang: Lang,
  religion: string,
  religionOther: string | null,
  name: string,
): ReactNode {
  const english: ReactNode = lang === 'bn' ? <span lang="en">{name}</span> : name;
  if (religion !== 'other' || religionOther === null) return english;
  const [before = '', after = ''] = t(lang, 'profile.read.religionOther', {
    religion: '\u0000',
    text: religionOther,
  }).split('\u0000');
  return (
    <>
      {before}
      {english}
      {after}
    </>
  );
}
