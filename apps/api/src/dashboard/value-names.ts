// R1-162: the names of the values of the dashboard lists. The statistics hold codes. The names of
// the category, the gender and the post are the option labels of the published configuration of the
// drive; the name of the district is in the master table. A code with no name stays a code: a value
// of an older version, or the free text of a district outside West Bengal. The console is English,
// so only the English name goes out.
import { PROFILE_FIELDS, STANDARD_FIELDS } from '@prb/eligibility';
import type { MasterItem } from '@prb/profile';
import type { RuleConfig } from '@prb/rules';
import type { StatisticCount } from '@prb/summary';

export interface NamedCount extends StatisticCount {
  /** The English name of the code. Not there when the code has no name. */
  name?: string;
}

interface CodeLists {
  byCategory: readonly StatisticCount[];
  byGender: readonly StatisticCount[];
  byDistrict: readonly StatisticCount[];
  byPost: readonly StatisticCount[];
}

type NamedLists = Record<keyof CodeLists, NamedCount[]>;

function optionNames(rules: RuleConfig | undefined, fieldId: string): ReadonlyMap<string, string> {
  const field = rules?.form.fields.find((one) => one.id === fieldId);
  const options = field !== undefined && 'options' in field ? field.options : [];
  return new Map(options.map((option) => [option.code, option.label.en]));
}

function named(list: readonly StatisticCount[], names: ReadonlyMap<string, string>): NamedCount[] {
  return list.map(({ value, count }) => {
    const name = value === null ? undefined : names.get(value);
    return name === undefined ? { value, count } : { value, name, count };
  });
}

/** rules undefined: the drive has no published configuration that can be read. */
export function withNames(
  lists: CodeLists,
  rules: RuleConfig | undefined,
  districts: readonly MasterItem[],
): NamedLists {
  return {
    byCategory: named(lists.byCategory, optionNames(rules, PROFILE_FIELDS.category)),
    byGender: named(lists.byGender, optionNames(rules, PROFILE_FIELDS.gender)),
    byDistrict: named(lists.byDistrict, new Map(districts.map((one) => [one.code, one.nameEn]))),
    byPost: named(lists.byPost, optionNames(rules, STANDARD_FIELDS.post)),
  };
}
