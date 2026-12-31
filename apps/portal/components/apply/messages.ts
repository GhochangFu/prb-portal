// The texts of the errors of the application form and of the service rule rows (R1-14 lead
// decision L10): the API gives the codes, the params and the labels; the portal makes the texts
// from apply.* of @prb/ui in the language of the page.
import type { DraftRuleItem, FieldIssue, FormModel } from '@prb/application/form';
import { formatDate, t, toBengaliDigits, type Lang, type MessageKey } from '@prb/ui';
import { rowsOf } from '../drives/rows';
import type { FieldConfig } from './display';

type CrossRule = FormModel['crossFieldRules'][number];

/** A number in the digits of the language, with no group separator (many numbers are years). */
function numberText(n: number, lang: Lang): string {
  return lang === 'bn' ? toBengaliDigits(String(n)) : String(n);
}

function noText(): never {
  throw new RangeError('the error has no text');
}

/** The key of the error "required": enter a value, or select an answer. */
function requiredKey(field: FieldConfig): MessageKey {
  return field.type === 'pick_list' || field.type === 'yes_no'
    ? 'apply.error.required.select'
    : 'apply.error.required.enter';
}

function wrongTypeKey(field: FieldConfig): MessageKey {
  switch (field.type) {
    case 'number':
      return 'apply.error.wrong_type.number';
    case 'date':
      return 'apply.error.wrong_type.date';
    case 'text':
      return 'apply.error.wrong_type.text';
    case 'pick_list':
    case 'yes_no':
      return 'apply.error.wrong_type.select';
  }
}

const FORMAT_KEYS: Readonly<Record<string, MessageKey>> = {
  name_bn: 'apply.error.format.name_bn',
  name_en: 'apply.error.format.name_en',
  mobile_in: 'apply.error.format.mobile_in',
  pin_in: 'apply.error.format.pin_in',
  email: 'apply.error.format.email',
};

function formatKey(field: FieldConfig): MessageKey {
  if (
    field.type === 'text' &&
    field.format !== undefined &&
    Object.hasOwn(FORMAT_KEYS, field.format)
  ) {
    return FORMAT_KEYS[field.format] ?? 'apply.error.format';
  }
  return 'apply.error.format';
}

/** The keys of a comparison of 2 dates or 2 numbers with no offset. */
const CROSS_KEYS: Readonly<Record<string, MessageKey>> = {
  'gt.date': 'apply.error.cross_field.gt.date',
  'gte.date': 'apply.error.cross_field.gte.date',
  'lt.date': 'apply.error.cross_field.lt.date',
  'lte.date': 'apply.error.cross_field.lte.date',
  'gt.number': 'apply.error.cross_field.gt.number',
  'gte.number': 'apply.error.cross_field.gte.number',
  'lt.number': 'apply.error.cross_field.lt.number',
  'lte.number': 'apply.error.cross_field.lte.number',
  'gt.number.offset': 'apply.error.cross_field.gt.number.offset',
  'gte.number.offset': 'apply.error.cross_field.gte.number.offset',
};

function crossText(lang: Lang, rule: CrossRule, form: FormModel): string {
  const left = form.fields.find((field) => field.id === rule.left) ?? noText();
  const right = form.fields.find((field) => field.id === rule.right) ?? noText();
  const offset = rule.offset ?? 0;
  const kind =
    left.type === right.type && (left.type === 'date' || left.type === 'number')
      ? left.type
      : 'other';
  const name = offset === 0 ? `${rule.op}.${kind}` : `${rule.op}.${kind}.offset`;
  const key = Object.hasOwn(CROSS_KEYS, name) ? CROSS_KEYS[name] : undefined;
  return t(lang, key ?? 'apply.error.cross_field.other', {
    left: left.label[lang],
    right: right.label[lang],
    offset: numberText(offset, lang),
  });
}

/** The text of an error in the page language. Throws RangeError for a code with no text. */
export function fieldErrorText(lang: Lang, issue: FieldIssue, form: FormModel): string {
  if (issue.code === 'too_large') return t(lang, 'apply.error.too_large');
  const field = form.fields.find((item) => item.id === issue.fieldId);
  if (issue.code === 'unknown_field') {
    // A field of another section has its label; a key that is not a field shows as it is.
    if (issue.fieldId === '') return t(lang, 'apply.error.unknown_field.long');
    return t(lang, 'apply.error.unknown_field', { label: field?.label[lang] ?? issue.fieldId });
  }
  if (field === undefined) return noText();
  const label = field.label[lang];
  switch (issue.code) {
    case 'required':
      return t(lang, requiredKey(field), { label });
    case 'below_min':
    case 'above_max':
      if (field.type !== 'number') return noText();
      return t(lang, 'apply.error.range', {
        label,
        min: numberText(field.min, lang),
        max: numberText(field.max, lang),
      });
    case 'too_many_decimals': {
      if (field.type !== 'number') return noText();
      return field.decimals === 0
        ? t(lang, 'apply.error.too_many_decimals.whole', { label })
        : t(lang, 'apply.error.too_many_decimals', {
            label,
            decimals: numberText(field.decimals, lang),
          });
    }
    case 'wrong_type':
      return t(lang, wrongTypeKey(field), { label });
    case 'not_in_list':
      return t(lang, 'apply.error.not_in_list', { label });
    case 'option_not_allowed':
      return t(lang, 'apply.error.option_not_allowed', { label });
    case 'too_long':
      if (field.type !== 'text') return noText();
      return t(lang, 'apply.error.too_long', { label, max: numberText(field.maxLength, lang) });
    case 'format':
      return t(lang, formatKey(field), { label });
    case 'invalid_date':
      return t(lang, 'apply.error.invalid_date', { label });
    case 'future_date':
      return t(lang, 'apply.error.future_date', {
        label,
        day: formatDate(String(issue.params.day), lang),
      });
    case 'from_profile':
      return t(lang, 'apply.error.from_profile', { label });
    case 'cross_field': {
      const rule = form.crossFieldRules.find((item) => item.id === issue.params.ruleId);
      return rule === undefined ? noText() : crossText(lang, rule, form);
    }
    default:
      return noText();
  }
}

/** The service rules whose row text comes from the texts of the portal, with params.years. */
const RULE_KEYS: Readonly<Record<string, MessageKey>> = {
  min_service: 'apply.rule.min_service',
  min_age_after_service: 'apply.rule.min_age_after_service',
};

/** The text of a rule row: apply.rule.<ruleId> with params.years (P10), else rule.text[lang]. */
export function ruleRowText(lang: Lang, rule: DraftRuleItem): string {
  const key = Object.hasOwn(RULE_KEYS, rule.ruleId) ? RULE_KEYS[rule.ruleId] : undefined;
  const years = rule.params?.years;
  if (key === undefined || typeof years !== 'number') return rule.text[lang];
  return t(lang, key, { years: numberText(years, lang) });
}

/** R1-157: a rule that is not met, with the value and its reason. */
export function brokenRuleText(lang: Lang, rule: DraftRuleItem): string {
  const value = rowsOf([rule], lang)[0]?.value ?? '';
  const text = ruleRowText(lang, rule);
  return value === '' ? text : `${text} (${value})`;
}
