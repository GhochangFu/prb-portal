// The "Needed because" text of a document (R1-60, lead decision L4, revamp §8.6): the portal makes
// it from the `requiredIf` condition of the drive file with the field and option labels of the form
// of the view. The condition is JSON of the API (planner decision P6), so each part is checked
// here. A condition that cannot be written readably gives the generic text: the text never shows
// a field ID, an option code or JSON. Pure: no browser call, and no field ID of a drive here.
import type { FormModel } from '@prb/application/form';
import { formatDate, t, toBengaliDigits, type Lang, type MessageKey } from '@prb/ui';

/** The longest text that shows; a longer text becomes the generic text. */
export const NEEDED_MAX_LENGTH = 160;

/** The deepest group that is read; a deeper one gives the generic text. */
const MAX_DEPTH = 8;

type Field = FormModel['fields'][number];

const COMPARE_KEYS: Readonly<Record<string, MessageKey>> = {
  eq: 'upload.needed.is',
  ne: 'upload.needed.isNot',
  gt: 'upload.needed.gt',
  gte: 'upload.needed.gte',
  lt: 'upload.needed.lt',
  lte: 'upload.needed.lte',
};

/** The words for a date: "before", not "less than" (R1-153). */
const DATE_KEYS: Readonly<Record<string, MessageKey>> = {
  gt: 'upload.needed.date.gt',
  gte: 'upload.needed.date.gte',
  lt: 'upload.needed.date.lt',
  lte: 'upload.needed.date.lte',
};

/** The opposite operator of a leaf (the `not` of the leaf). */
const OPPOSITE: Readonly<Record<string, string>> = {
  eq: 'ne',
  ne: 'eq',
  in: 'not_in',
  not_in: 'in',
  gt: 'lte',
  lte: 'gt',
  gte: 'lt',
  lt: 'gte',
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(): never {
  throw new Error('unreadable');
}

function digits(text: string, lang: Lang): string {
  return lang === 'bn' ? toBengaliDigits(text) : text;
}

function fieldOf(form: FormModel, node: Readonly<Record<string, unknown>>): Field {
  const id = node.field;
  if (typeof id !== 'string') fail();
  return form.fields.find((field) => field.id === id) ?? fail();
}

/** "a", "a or b", "a, b or c". */
function listText(items: readonly string[], lang: Lang): string {
  const last = items.at(-1);
  if (last === undefined) fail();
  if (items.length === 1) return last;
  return t(lang, 'upload.needed.listOr', { list: items.slice(0, -1).join(', '), last });
}

/** The labels of the codes in the order of the options of the form. */
function optionsText(field: Field, codes: unknown, lang: Lang): string {
  if (field.type !== 'pick_list' || !Array.isArray(codes) || codes.length === 0) fail();
  const wanted = new Set<string>();
  for (const code of codes) {
    if (typeof code !== 'string') fail();
    wanted.add(code);
  }
  const labels = field.options
    .filter((option) => wanted.has(option.code))
    .map((option) => option.label[lang]);
  if (labels.length !== wanted.size) fail();
  return listText(labels, lang);
}

/** The text of a value of eq or ne. */
function valueText(field: Field, value: unknown, lang: Lang): string {
  switch (field.type) {
    case 'pick_list': {
      const option = field.options.find((item) => item.code === value);
      return option === undefined ? fail() : option.label[lang];
    }
    case 'yes_no':
      return typeof value === 'boolean' ? t(lang, value ? 'apply.yes' : 'apply.no') : fail();
    default:
      return orderedText(field, value, lang);
  }
}

/** The text of a value of a number or a date field. */
function orderedText(field: Field, value: unknown, lang: Lang): string {
  if (field.type === 'number' && typeof value === 'number' && Number.isFinite(value)) {
    return digits(String(value), lang);
  }
  if (field.type === 'date' && typeof value === 'string') {
    // A date that is not valid throws: the generic text.
    return formatDate(value, lang);
  }
  return fail();
}

function leafText(
  op: string,
  node: Readonly<Record<string, unknown>>,
  form: FormModel,
  lang: Lang,
): string {
  const field = fieldOf(form, node);
  const label = field.label[lang];
  switch (op) {
    case 'in':
    case 'not_in':
      return t(lang, op === 'in' ? 'upload.needed.is' : 'upload.needed.isNot', {
        field: label,
        value: optionsText(field, node.values, lang),
      });
    case 'is_true':
      if (field.type !== 'yes_no') fail();
      return t(lang, 'upload.needed.is', { field: label, value: t(lang, 'apply.yes') });
    case 'is_false':
      // Only from `not` of is_true.
      if (field.type !== 'yes_no') fail();
      return t(lang, 'upload.needed.is', { field: label, value: t(lang, 'apply.no') });
    case 'is_set':
      return t(lang, 'upload.needed.isSet', { field: label });
    case 'eq':
    case 'ne':
      return t(lang, COMPARE_KEYS[op] ?? fail(), {
        field: label,
        value: valueText(field, node.value, lang),
      });
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      return t(lang, (field.type === 'date' ? DATE_KEYS : COMPARE_KEYS)[op] ?? fail(), {
        field: label,
        value: orderedText(field, node.value, lang),
      });
    default:
      return fail();
  }
}

function nodeText(
  node: unknown,
  form: FormModel,
  lang: Lang,
  depth: number,
  outer?: 'all' | 'any',
): string {
  if (!isRecord(node) || depth > MAX_DEPTH || typeof node.op !== 'string') fail();
  const op = node.op;
  if (op === 'all' || op === 'any') {
    if (!Array.isArray(node.of) || node.of.length === 0) fail();
    // An `all` with an `any` inside it (or the reverse, at any depth) has no plain text: "A, or B
    // and C" could read as "A or (B and C)". The generic text shows (lead review).
    if (outer !== undefined && outer !== op) fail();
    const parts = node.of.map((child: unknown) => nodeText(child, form, lang, depth + 1, op));
    const key = op === 'all' ? 'upload.needed.and' : 'upload.needed.or';
    return parts.reduce((a, b) => t(lang, key, { a, b }));
  }
  if (op === 'not') {
    const inner = node.of;
    if (!isRecord(inner) || typeof inner.op !== 'string') fail();
    if (inner.op === 'is_true') return leafText('is_false', inner, form, lang);
    const opposite = Object.hasOwn(OPPOSITE, inner.op) ? OPPOSITE[inner.op] : undefined;
    return opposite === undefined ? fail() : leafText(opposite, inner, form, lang);
  }
  if (op === 'is_false') fail();
  return leafText(op, node, form, lang);
}

/**
 * null: upload.needed.all. A leaf: the label of the field of `form` and, for a pick_list, the labels of
 * the options in the order of the form; a yes_no value is apply.yes or apply.no; a number has the digits
 * of the language. `not` of is_true is "<field> is No"; `not` of eq, ne, in, not_in, gt, gte, lt, lte is
 * the opposite leaf. `all` joins with upload.needed.and, `any` with upload.needed.or.
 * A field that is not in the form, an option code that is not an option, a shape that is not known,
 * `not` of another node, or a text longer than NEEDED_MAX_LENGTH: upload.needed.generic.
 */
export function neededBecauseOf(condition: unknown, form: FormModel, lang: Lang): string {
  if (condition === null) return t(lang, 'upload.needed.all');
  try {
    const text = nodeText(condition, form, lang, 1);
    if (text.length <= NEEDED_MAX_LENGTH) return text;
  } catch {
    // Unreadable, or a shape that broke a step: the generic text, never an error.
  }
  return t(lang, 'upload.needed.generic');
}
