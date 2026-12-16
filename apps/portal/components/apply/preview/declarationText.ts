// The texts of the declaration of the preview (R1-16 lead decision L2): the text of an item of the
// drive file, or the portal text of a default set of 2024.
import type { DeclarationItemView, DeclarationView, DraftView } from '@prb/application/form';
import { t, type Lang, type MessageKey } from '@prb/ui';

/** The portal texts of the default sets, by set and item ID. */
const SET_KEYS: Readonly<Record<string, Readonly<Record<string, MessageKey>>>> = {
  constable2024: {
    a: 'declaration.constable2024.a',
    b: 'declaration.constable2024.b',
    c: 'declaration.constable2024.c',
    d: 'declaration.constable2024.d',
    e: 'declaration.constable2024.e',
  },
  si2024: {
    a: 'declaration.si2024.a',
    b: 'declaration.si2024.b',
    c: 'declaration.si2024.c',
    d: 'declaration.si2024.d',
    e: 'declaration.si2024.e',
    f: 'declaration.si2024.f',
  },
  // R1-61 P13: item d of a v2 set has a choiceField; its texts are d.yes, d.no and d.none.
  constable2024_v2: {
    a: 'declaration.constable2024_v2.a',
    b: 'declaration.constable2024_v2.b',
    c: 'declaration.constable2024_v2.c',
    e: 'declaration.constable2024_v2.e',
  },
  si2024_v2: {
    a: 'declaration.si2024_v2.a',
    b: 'declaration.si2024_v2.b',
    c: 'declaration.si2024_v2.c',
    e: 'declaration.si2024_v2.e',
    f: 'declaration.si2024_v2.f',
  },
};

/**
 * The text of an item: its own text in the language, else the portal text declaration.<set>.<id>.
 * An item with a choiceField (R1-61 P13) has the text .yes for the answer true, .no for false and
 * .none for no answer. '' when the portal has no such text.
 */
export function declarationTextOf(
  lang: Lang,
  declaration: DeclarationView,
  item: DeclarationItemView,
  values: DraftView['values'],
): string {
  if (item.text !== null) return item.text[lang];
  if (item.choiceField !== null) {
    const answer = values[item.choiceField];
    const suffix = answer === true ? 'yes' : answer === false ? 'no' : 'none';
    return t(lang, `declaration.${declaration.set}.${item.id}.${suffix}` as MessageKey);
  }
  const keys = Object.hasOwn(SET_KEYS, declaration.set) ? SET_KEYS[declaration.set] : undefined;
  const key = keys !== undefined && Object.hasOwn(keys, item.id) ? keys[item.id] : undefined;
  return key === undefined ? '' : t(lang, key);
}
