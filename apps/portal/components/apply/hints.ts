// The limits of an answer as a text before the answer (R1-157). They come from the configuration of the
// field, so each drive has them with no text in its file. The errors of the same limits are in
// messages.ts.
import { t, toBengaliDigits, type Lang } from '@prb/ui';
import type { FieldConfig } from './display';

function numberText(n: number, lang: Lang): string {
  return lang === 'bn' ? toBengaliDigits(String(n)) : String(n);
}

/** The range of a number, and the latest day of an issue date; undefined: no limit to tell. */
export function limitHintOf(lang: Lang, field: FieldConfig): string | undefined {
  if (field.type === 'number') {
    return t(lang, 'apply.hint.range', {
      min: numberText(field.min, lang),
      max: numberText(field.max, lang),
    });
  }
  if (field.type === 'date' && field.notFuture === true) return t(lang, 'apply.hint.notFuture');
  return undefined;
}

/** The length of a text, for the details of a document: the box takes no more characters. */
export function lengthHintOf(lang: Lang, field: FieldConfig): string | undefined {
  return field.type === 'text'
    ? t(lang, 'apply.hint.length', { max: numberText(field.maxLength, lang) })
    : undefined;
}

/** The hints in 1 text; undefined: no hint. */
export function joinHints(...hints: readonly (string | undefined)[]): string | undefined {
  const shown = hints.filter((hint) => hint !== undefined);
  return shown.length === 0 ? undefined : shown.join(' ');
}
