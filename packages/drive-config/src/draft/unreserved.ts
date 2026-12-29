// R1-149 (owner decision of 2026-12-29): the category UR has the name "Unreserved (UR)", as in the
// profile, never "General". The drive files of 2024 are recorded versions and keep the old word; a
// draft that starts from one of them gets the new word. Pure.
import type { Json } from '@prb/drives';
import type { Tree } from './tree.js';

const CATEGORY_FIELD = 'category';
const UR_CODE = 'G';
const NEW_LABEL = { en: 'Unreserved (UR)', bn: 'অসংরক্ষিত (ইউআর)' };
const OLD_LABEL: Readonly<Record<string, string>> = { en: 'General', bn: 'সাধারণ' };
/** The old word with "(UR)" can only be the category, so it changes in each text. */
const PHRASES: readonly (readonly [RegExp, string])[] = [
  [/\bGeneral \(UR\)/g, NEW_LABEL.en],
  [/সাধারণ \(ইউ ?আর\)/g, NEW_LABEL.bn],
];

function isObject(value: Json | undefined): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The option with the new label, only where the label has exactly the old word. */
function urOption(option: Json): Json {
  if (!isObject(option) || option.code !== UR_CODE || !isObject(option.label)) return option;
  const label = Object.fromEntries(
    Object.entries(option.label).map(([lang, text]) => [
      lang,
      (lang === 'en' || lang === 'bn') && text === OLD_LABEL[lang] ? NEW_LABEL[lang] : text,
    ]),
  );
  return { ...option, label };
}

function changed(value: Json): Json {
  if (typeof value === 'string') {
    return PHRASES.reduce((text, [old, next]) => text.replace(old, next), value);
  }
  if (Array.isArray(value)) return value.map(changed);
  if (!isObject(value)) return value;
  const next = Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, changed(entry)]),
  );
  return next.id === CATEGORY_FIELD && Array.isArray(next.options)
    ? { ...next, options: next.options.map(urOption) }
    : next;
}

/** A copy of the configuration with "Unreserved (UR)" for the category UR. */
export function withUnreserved(tree: Tree): Tree {
  return Object.fromEntries(Object.entries(tree).map(([key, value]) => [key, changed(value)]));
}
