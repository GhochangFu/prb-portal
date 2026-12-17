// The texts of the portal in English and Bengali (owner answer 3: one file for each language).
import bn from '../../i18n/bn.json' with { type: 'json' };
import en from '../../i18n/en.json' with { type: 'json' };

export type Lang = 'en' | 'bn';

export const LANGS: readonly Lang[] = ['en', 'bn'];

export type MessageKey = keyof typeof en;

// The type makes each key of en.json a required key of bn.json.
const MESSAGES: Readonly<Record<Lang, Readonly<Record<MessageKey, string>>>> = { en, bn };

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * The keys whose Bengali value has no Bengali letter by design (A-, A, A+, English; R1-61: the
 * names of the religion and community options stay in English until the translation review, and 2
 * patterns have only placeholders and signs).
 */
const NO_BENGALI_LETTER = new Set([
  'shell.textSmaller',
  'shell.textNormal',
  'shell.textLarger',
  'shell.languageEnglish',
  'profile.religion.hinduism',
  'profile.religion.islam',
  'profile.religion.christianity',
  'profile.religion.sikhism',
  'profile.religion.jainism',
  'profile.religion.buddhism',
  'profile.religion.jewish',
  'profile.religion.other',
  'profile.community.rajbansi',
  'profile.community.garwali',
  'profile.community.gorkha',
  'profile.read.religionOther',
  'profile.read.marks',
]);

const BENGALI_LETTER = /[ঀ-৿]/;

/**
 * The text of a key in a language. Each `{name}` gets `params.name`; a placeholder with no
 * parameter stays as it is. The caller formats a number first (`formatNumber(n, lang)`).
 */
export function t(lang: Lang, key: MessageKey, params?: Readonly<Record<string, string>>): string {
  const text = MESSAGES[lang][key];
  if (params === undefined) return text;
  return text.replace(PLACEHOLDER, (match, name: string) => params[name] ?? match);
}

function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
}

/** Compares the 2 translation files. The result has one line for each problem, or is empty. */
export function checkTranslations(
  en: Readonly<Record<string, string>>,
  bn: Readonly<Record<string, string>>,
): string[] {
  const problems: string[] = [];
  for (const [key, enValue] of Object.entries(en)) {
    const bnValue = bn[key];
    if (bnValue === undefined) {
      problems.push(`bn: missing key ${key}`);
      continue;
    }
    if (bnValue === '') {
      problems.push(`bn: empty value ${key}`);
      continue;
    }
    for (const name of placeholdersOf(enValue)) {
      if (!bnValue.includes(`{${name}}`)) problems.push(`bn: placeholder {${name}} missing ${key}`);
    }
    if (!NO_BENGALI_LETTER.has(key) && !BENGALI_LETTER.test(bnValue)) {
      problems.push(`bn: no Bengali letter ${key}`);
    }
  }
  for (const [key, enValue] of Object.entries(en)) {
    if (enValue === '') problems.push(`en: empty value ${key}`);
  }
  for (const key of Object.keys(bn)) {
    if (!Object.hasOwn(en, key)) problems.push(`bn: extra key ${key}`);
  }
  return problems;
}
