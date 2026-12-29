import { ageOn } from '@prb/rules';
import type { Condition, FieldConfig, LocalText, ProfileArea, RuleConfig } from '@prb/rules';
import { MONTHS, TEMPLATES } from './templates.js';
import type { TemplateKey } from './templates.js';

type Lang = 'en' | 'bn';

export type RuleTextCause =
  | 'unknown_rule'
  | 'unknown_field'
  | 'unknown_option'
  | 'unsupported_operator'
  | 'unsupported_value'
  /** R1-87 P9: a rule on an area field with no master name for a code (or no names at all). */
  | 'unknown_area';

/** The master names of the districts and the subdivisions, by code (R1-87 P9). */
export interface AreaNames {
  districts: ReadonlyMap<string, LocalText>;
  subdivisions: ReadonlyMap<string, LocalText>;
}

/** A rule whose text the package cannot make (planner decision P7). */
export class RuleTextError extends Error {
  override readonly name = 'RuleTextError';

  constructor(
    readonly ruleId: string,
    override readonly cause: RuleTextCause,
  ) {
    super(`no text for the rule ${ruleId}: ${cause}`);
  }
}

/** The text for a rule with no text of its own (P7). */
export const GENERIC_RULE_TEXT: LocalText = { en: TEMPLATES.en.generic, bn: TEMPLATES.bn.generic };

const BENGALI_ZERO = 0x09e6;
const ISO_DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** Each ASCII digit as the Bengali digit. */
export function toBengaliDigits(text: string): string {
  return text.replace(/[0-9]/g, (digit) => String.fromCodePoint(BENGALI_ZERO + Number(digit)));
}

function digits(text: string, lang: Lang): string {
  return lang === 'bn' ? toBengaliDigits(text) : text;
}

/** The template with its placeholders filled. */
function fill(lang: Lang, key: TemplateKey, params: Readonly<Record<string, string>>): string {
  return TEMPLATES[lang][key].replace(/\{([a-z]+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? (params[name] ?? whole) : whole,
  );
}

function local(make: (lang: Lang) => string): LocalText {
  return { en: make('en'), bn: make('bn') };
}

/** `1 January 2024` and `১ জানুয়ারি ২০২৪`. Throws RangeError for a text that is not a date. */
export function dateText(iso: string): LocalText {
  const match = ISO_DATE.exec(iso);
  // ageOn of @prb/rules gives null for a text that is not a real date.
  if (match === null || ageOn(iso, iso) === null) {
    throw new RangeError('not a date');
  }
  const [, year = '', month = '', day = ''] = match;
  return local((lang) => {
    const name = MONTHS[lang][Number(month) - 1] ?? '';
    return digits(`${String(Number(day))} ${name} ${year}`, lang);
  });
}

/** The text of the age rule: the reference date and the limits of the band (null: no limits). */
export function ageRuleText(rules: RuleConfig, bandId: string | null): LocalText {
  const age = rules.age;
  if (age === undefined) {
    return GENERIC_RULE_TEXT;
  }
  const date = dateText(age.referenceDate);
  const band = bandId === null ? undefined : age.bands.find((entry) => entry.id === bandId);
  return local((lang) =>
    band === undefined
      ? fill(lang, 'ageNoBand', { date: date[lang] })
      : fill(lang, 'ageBand', {
          date: date[lang],
          min: digits(String(band.minYears), lang),
          max: digits(String(band.maxYears), lang),
        }),
  );
}

/** R1-146: the rule of the highest age with the completed years of service, and 1 example. */
export function serviceRunText(run: {
  base: number;
  cap: number;
  exampleYears: number;
}): LocalText {
  return local((lang) =>
    fill(lang, 'ageServiceRun', {
      base: digits(String(run.base), lang),
      cap: digits(String(run.cap), lang),
      years: digits(String(run.exampleYears), lang),
      max: digits(String(run.base + run.exampleYears), lang),
    }),
  );
}

/** "You are 28 years 6 months 17 days". null when `ageOn` gives null or the drive has no age. */
export function ageValueText(rules: RuleConfig, birthDate: string): LocalText | null {
  const age = rules.age === undefined ? null : ageOn(birthDate, rules.age.referenceDate);
  if (age === null) {
    return null;
  }
  return local((lang) =>
    fill(lang, 'ageValue', {
      years: digits(String(age.years), lang),
      months: digits(String(age.months), lang),
      days: digits(String(age.days), lang),
    }),
  );
}

/** The texts of the conditions of 1 rule. Each method throws RuleTextError. */
class RuleWriter {
  constructor(
    private readonly rules: RuleConfig,
    private readonly ruleId: string,
    private readonly lang: Lang,
    private readonly areaNames: AreaNames | undefined,
  ) {}

  private fail(cause: RuleTextCause): never {
    throw new RuleTextError(this.ruleId, cause);
  }

  private field(id: string): FieldConfig {
    return this.rules.form.fields.find((entry) => entry.id === id) ?? this.fail('unknown_field');
  }

  private optionLabel(field: FieldConfig, value: unknown): string {
    if (field.type !== 'pick_list' || typeof value !== 'string') {
      return this.fail('unsupported_value');
    }
    const option = field.options.find((entry) => entry.code === value);
    return option?.label[this.lang] ?? this.fail('unknown_option');
  }

  private dateValue(value: unknown): string {
    if (typeof value !== 'string' || !ISO_DATE.test(value) || ageOn(value, value) === null) {
      return this.fail('unsupported_value');
    }
    return dateText(value)[this.lang];
  }

  private numberValue(value: unknown): string {
    return typeof value === 'number'
      ? digits(String(value), this.lang)
      : this.fail('unsupported_value');
  }

  private value(field: FieldConfig, value: unknown): string {
    switch (field.type) {
      case 'pick_list':
        return this.optionLabel(field, value);
      case 'yes_no':
        if (typeof value !== 'boolean') {
          return this.fail('unsupported_value');
        }
        return TEMPLATES[this.lang][value ? 'yes' : 'no'];
      case 'date':
        return this.dateValue(value);
      case 'number':
        return this.numberValue(value);
      default:
        return this.fail('unsupported_value');
    }
  }

  private compare(op: 'gt' | 'gte' | 'lt' | 'lte', field: FieldConfig, value: unknown): string {
    const label = field.label[this.lang];
    if (field.type === 'date') {
      return fill(this.lang, `${op}_date`, { field: label, value: this.dateValue(value) });
    }
    if (field.type === 'number') {
      return fill(this.lang, `${op}_number`, { field: label, value: this.numberValue(value) });
    }
    return this.fail('unsupported_operator');
  }

  /** The master names of 1 list, joined with `or` (P8). A missing name throws `unknown_area`. */
  private areaNamesOf(codes: readonly string[], names: ReadonlyMap<string, LocalText>): string {
    const joiner = ` ${TEMPLATES[this.lang].or} `;
    return codes
      .map((code) => names.get(code)?.[this.lang] ?? this.fail('unknown_area'))
      .join(joiner);
  }

  /** "Permanent address is (not) in the district ... or the subdivision ..." (P8). */
  private areaText(area: ProfileArea, inside: boolean): string {
    const names = this.areaNames ?? this.fail('unknown_area');
    const parts: string[] = [];
    if (area.districts.length > 0) {
      const list = this.areaNamesOf(area.districts, names.districts);
      parts.push(fill(this.lang, 'area_districts', { names: list }));
    }
    if (area.subdivisions.length > 0) {
      const list = this.areaNamesOf(area.subdivisions, names.subdivisions);
      parts.push(fill(this.lang, 'area_subdivisions', { names: list }));
    }
    const places = parts.join(` ${TEMPLATES[this.lang].or} `);
    return fill(this.lang, inside ? 'area_in' : 'area_not_in', { places });
  }

  /** The area of a condition on an area field and its side (P8), else null. */
  private areaSide(condition: Condition): { area: ProfileArea; inside: boolean } | null {
    if (condition.op === 'not') {
      const side = this.areaSide(condition.of);
      return side === null ? null : { area: side.area, inside: !side.inside };
    }
    let inside: boolean;
    if (condition.op === 'is_true') {
      inside = true;
    } else if (
      (condition.op === 'eq' || condition.op === 'ne') &&
      typeof condition.value === 'boolean'
    ) {
      inside = (condition.op === 'eq') === condition.value;
    } else {
      return null;
    }
    const area = this.rules.profileAreas?.find((entry) => entry.field === condition.field);
    return area === undefined ? null : { area, inside };
  }

  /** The text of a condition. A group inside a group is in round brackets. */
  text(condition: Condition, nested = false): string {
    const side = this.areaSide(condition);
    if (side !== null) {
      return this.areaText(side.area, side.inside);
    }
    switch (condition.op) {
      case 'all':
      case 'any': {
        const joiner = ` ${TEMPLATES[this.lang][condition.op === 'all' ? 'and' : 'or']} `;
        const joined = condition.of.map((part) => this.text(part, true)).join(joiner);
        return nested ? `(${joined})` : joined;
      }
      case 'not':
        return fill(this.lang, 'not', { condition: this.text(condition.of) });
      case 'eq':
      case 'ne': {
        const field = this.field(condition.field);
        return fill(this.lang, condition.op, {
          field: field.label[this.lang],
          value: this.value(field, condition.value),
        });
      }
      case 'in':
      case 'not_in': {
        const field = this.field(condition.field);
        const joiner = ` ${TEMPLATES[this.lang].or} `;
        const labels = condition.values.map((code) => this.optionLabel(field, code));
        return fill(this.lang, condition.op, {
          field: field.label[this.lang],
          value: labels.join(joiner),
        });
      }
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte':
        return this.compare(condition.op, this.field(condition.field), condition.value);
      case 'is_true':
      case 'is_set':
        return fill(this.lang, condition.op, {
          field: this.field(condition.field).label[this.lang],
        });
      default:
        return this.fail('unsupported_operator');
    }
  }
}

/**
 * The text of an eligibility rule, from the labels of the configuration. Throws RuleTextError.
 * A rule with an area condition (R1-87) needs `areaNames` with each code of its area.
 */
export function ruleText(rules: RuleConfig, ruleId: string, areaNames?: AreaNames): LocalText {
  const rule = rules.eligibility.rules.find((entry) => entry.id === ruleId);
  if (rule === undefined) {
    throw new RuleTextError(ruleId, 'unknown_rule');
  }
  return local((lang) => {
    const writer = new RuleWriter(rules, ruleId, lang, areaNames);
    const check = writer.text(rule.check);
    return rule.when === undefined
      ? check
      : fill(lang, 'ruleWhen', { when: writer.text(rule.when), check });
  });
}

/**
 * R1-103: the text of a condition of an age band, a fee row or a document (`id`). Throws
 * RuleTextError, as `ruleText`.
 */
export function conditionText(
  rules: RuleConfig,
  id: string,
  condition: Condition,
  areaNames?: AreaNames,
): LocalText {
  return local((lang) => new RuleWriter(rules, id, lang, areaNames).text(condition));
}
