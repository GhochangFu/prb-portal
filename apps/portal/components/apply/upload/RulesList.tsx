// The rule lists of the photo and the signature (R1-60, revamp §8.1, §8.2): the legacy rules of
// revamp §9.1 P and S in plain English. The cards (in a `details`) and the rules window use them.
import { t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';

const PHOTO_RULE_KEYS = [
  'upload.photo.rule1',
  'upload.photo.rule2',
  'upload.photo.rule3',
  'upload.photo.rule4',
  'upload.photo.rule5',
  'upload.photo.rule6',
  'upload.photo.rule7',
  'upload.photo.rule8',
  'upload.photo.rule9',
] as const;

/** 1 `ul` with the 9 photo rules, in the legacy order (TC-R1-60-07). */
export function PhotoRules({ lang }: { lang: Lang }): ReactElement {
  return (
    <ul className="rb-upload-rules">
      {PHOTO_RULE_KEYS.map((key) => (
        <li key={key}>{t(lang, key)}</li>
      ))}
    </ul>
  );
}

/** The signature rule and a `ul` with the 2 legacy examples (TC-R1-60-12). */
export function SignatureRules({ lang }: { lang: Lang }): ReactElement {
  return (
    <>
      <p>{t(lang, 'upload.signature.rule')}</p>
      <ul className="rb-upload-rules">
        <li>{t(lang, 'upload.signature.exampleA')}</li>
        <li>{t(lang, 'upload.signature.exampleB')}</li>
      </ul>
    </>
  );
}
