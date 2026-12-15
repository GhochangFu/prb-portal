// The texts of the photo card and the signature card (R1-60, P9): the card titles and the
// declaration texts. Pure; no 'use client': the read-only view after the close (a server
// component) calls these functions too.
import { t, type Lang } from '@prb/ui';

export type PictureKind = 'photo' | 'signature';

/** The card title of each kind (P9): not the label of the API. */
export const CARD_TITLE_KEYS = {
  photo: 'upload.photo.title',
  signature: 'upload.signature.title',
} as const;

const DECLARATION_KEYS = {
  photo: 'upload.declaration.photo',
  signature: 'upload.declaration.signature',
} as const;

/** The card title of a kind in a language. */
export function cardTitleOf(kind: PictureKind, lang: Lang): string {
  return t(lang, CARD_TITLE_KEYS[kind]);
}

/** The text of a declaration in a language. */
export function declarationTextOf(kind: PictureKind, lang: Lang): string {
  return t(lang, DECLARATION_KEYS[kind]);
}
