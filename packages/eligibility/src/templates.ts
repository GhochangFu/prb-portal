// The texts of the rules in English and in Bengali (planner decision P6). The month names are
// the tables of packages/ui/src/text/format.ts, character for character. Each text is in NFC.

/** The names of the templates. */
export type TemplateKey =
  | 'ageBand'
  | 'ageNoBand'
  | 'ageServiceRun'
  | 'ageValue'
  | 'ruleWhen'
  | 'generic'
  | 'yes'
  | 'no'
  | 'and'
  | 'or'
  | 'eq'
  | 'ne'
  | 'in'
  | 'not_in'
  | 'is_true'
  | 'is_set'
  | 'not'
  | 'gt_date'
  | 'gte_date'
  | 'lt_date'
  | 'lte_date'
  | 'gt_number'
  | 'gte_number'
  | 'lt_number'
  | 'lte_number'
  // R1-87 (planner decision P8): the text of a condition on an area field.
  | 'area_in'
  | 'area_not_in'
  | 'area_districts'
  | 'area_subdivisions';

export const TEMPLATES: Readonly<Record<'en' | 'bn', Readonly<Record<TemplateKey, string>>>> = {
  en: {
    ageBand: 'Age on {date}: {min} to {max} years',
    ageNoBand: 'Age on {date}',
    ageServiceRun:
      'The highest age is {base} years, plus 1 year for each completed year of service, but not more than {cap} years. Example: with {years} years of service, up to {max} years.',
    ageValue: 'You are {years} years {months} months {days} days',
    ruleWhen: 'If {when}, then {check}',
    generic: 'A rule of this advertisement',
    yes: 'Yes',
    no: 'No',
    and: 'and',
    or: 'or',
    eq: '{field} is {value}',
    ne: '{field} is not {value}',
    in: '{field} is {value}',
    not_in: '{field} is not {value}',
    is_true: '{field} is Yes',
    is_set: '{field} is given',
    not: 'not ({condition})',
    gt_date: '{field} is after {value}',
    gte_date: '{field} is on or after {value}',
    lt_date: '{field} is before {value}',
    lte_date: '{field} is on or before {value}',
    gt_number: '{field} is more than {value}',
    gte_number: '{field} is {value} or more',
    lt_number: '{field} is less than {value}',
    lte_number: '{field} is {value} or less',
    area_in: 'Permanent address is in {places}',
    area_not_in: 'Permanent address is not in {places}',
    area_districts: 'the district {names}',
    area_subdivisions: 'the subdivision {names}',
  },
  bn: {
    ageBand: '{date} তারিখে বয়স: {min} থেকে {max} বছর',
    ageNoBand: '{date} তারিখে বয়স',
    // R1-146: a draft, for the Board with the other Bengali texts.
    ageServiceRun:
      'সর্বোচ্চ বয়স {base} বছর, তার সঙ্গে সম্পূর্ণ পরিষেবার প্রতি বছরের জন্য ১ বছর, তবে {cap} বছরের বেশি নয়। উদাহরণ: {years} বছরের পরিষেবা থাকলে সর্বোচ্চ {max} বছর।',
    ageValue: 'আপনার বয়স {years} বছর {months} মাস {days} দিন',
    ruleWhen: 'যদি {when}, তবে {check}',
    generic: 'এই বিজ্ঞপ্তির একটি শর্ত',
    yes: 'হ্যাঁ',
    no: 'না',
    and: 'এবং',
    or: 'বা',
    eq: '{field} হল {value}',
    ne: '{field} {value} নয়',
    in: '{field} হল {value}',
    not_in: '{field} {value} নয়',
    is_true: '{field} হল হ্যাঁ',
    is_set: '{field} দেওয়া আছে',
    not: '({condition}) নয়',
    gt_date: '{field} {value}-এর পরে',
    gte_date: '{field} {value} বা তার পরে',
    lt_date: '{field} {value}-এর আগে',
    lte_date: '{field} {value} বা তার আগে',
    gt_number: '{field} {value}-এর বেশি',
    gte_number: '{field} {value} বা তার বেশি',
    lt_number: '{field} {value}-এর কম',
    lte_number: '{field} {value} বা তার কম',
    // The 4 R1-87 texts are drafts (the PR body lists them).
    area_in: 'স্থায়ী ঠিকানা {places}-এর মধ্যে',
    area_not_in: 'স্থায়ী ঠিকানা {places}-এর মধ্যে নয়',
    area_districts: '{names} জেলা',
    area_subdivisions: '{names} মহকুমা',
  },
};

export const MONTHS: Readonly<Record<'en' | 'bn', readonly string[]>> = {
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  bn: [
    'জানুয়ারি',
    'ফেব্রুয়ারি',
    'মার্চ',
    'এপ্রিল',
    'মে',
    'জুন',
    'জুলাই',
    'আগস্ট',
    'সেপ্টেম্বর',
    'অক্টোবর',
    'নভেম্বর',
    'ডিসেম্বর',
  ],
};
