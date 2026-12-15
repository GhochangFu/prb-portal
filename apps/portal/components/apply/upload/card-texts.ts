// The texts of the photo card and the signature card (R1-60, P9): the card titles and the
// declaration texts. Pure; no 'use client': the read-only view after the close (a server
// component) calls these functions too.
import { DECLARATION_TEXTS } from '@prb/application/form';
import { t, type Lang, type MessageKey } from '@prb/ui';

export type PictureKind = 'photo' | 'signature';

/** The card title of each kind (P9): not the label of the API. */
export const CARD_TITLE_KEYS = {
  photo: 'upload.photo.title',
  signature: 'upload.signature.title',
} as const;

/** The card title of a kind in a language. */
export function cardTitleOf(kind: PictureKind, lang: Lang): string {
  return t(lang, CARD_TITLE_KEYS[kind]);
}

/** The text of a declaration in a language: the key that the draft stores (item gate), so the
 * shown text and the stored `textKey` cannot drift apart. The i18n tests check each key. */
export function declarationTextOf(kind: PictureKind, lang: Lang): string {
  return t(lang, DECLARATION_TEXTS[kind].textKey as MessageKey);
}
