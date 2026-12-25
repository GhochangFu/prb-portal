// The values in the texts of the help and policy pages (R1-104). A text has the name of a value, for
// example `{email}` or `{idleTime}`. A contact detail comes only from site-settings.json. A time or a
// limit comes from the settings of the server (textSettings). A line with an empty value is left out,
// so a page never has a label without a value or a placeholder.
import { type BoardSettings, type Lang, t, toBengaliDigits } from '@prb/ui';
import { formatDuration } from './account-format';
import type { Block, Item, Section } from './page-texts';
import type { TextSettings } from './portal-env';

export const CONTACT_NAMES = [
  'helpline',
  'hours',
  'email',
  'officePhone',
  'officeHours',
  'address',
  'website',
] as const;

export type ContactName = (typeof CONTACT_NAMES)[number];

/** The times and the limits. A later setting needs a name here and a line in `textValues`. */
export const SETTING_NAMES = [
  'codeLife',
  'codeWait',
  'codeLimit',
  'codeWindow',
  'codeDayLimit',
  'idleTime',
  'sessionTime',
  'deviceTime',
] as const;

export type ValueName = ContactName | (typeof SETTING_NAMES)[number];
export type TextValues = Readonly<Record<ValueName, string>>;

/** Each name that a text can have between `{` and `}`. */
export const VALUE_NAMES: readonly ValueName[] = [...CONTACT_NAMES, ...SETTING_NAMES];

const PLACEHOLDER = /\{(\w+)\}/g;

/** The names between `{` and `}` in a text. */
export function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '');
}

/** `1 code`, `5 codes`. */
function codes(lang: Lang, n: number): string {
  const digits = lang === 'bn' ? toBengaliDigits(String(n)) : String(n);
  return t(lang, n === 1 ? 'text.code' : 'text.codes', { n: digits });
}

/** The values in the language of the text. */
export function textValues(settings: BoardSettings, times: TextSettings, lang: Lang): TextValues {
  const bn = lang === 'bn';
  return {
    helpline: settings.helpline,
    hours: bn ? settings.hoursBn : settings.hours,
    email: settings.email,
    officePhone: settings.officePhone,
    officeHours: bn ? settings.officeHoursBn : settings.officeHours,
    address: bn ? settings.addressBn : settings.address,
    website: settings.website,
    codeLife: formatDuration(lang, times.otpTtlSeconds),
    codeWait: formatDuration(lang, times.otpResendCooldownSeconds),
    codeLimit: codes(lang, times.otpRecipientLimit),
    codeWindow: formatDuration(lang, times.otpRecipientWindowSeconds),
    codeDayLimit: codes(lang, times.otpRecipientDayLimit),
    idleTime: formatDuration(lang, times.sessionIdleSeconds),
    sessionTime: formatDuration(lang, times.sessionAbsoluteSeconds),
    deviceTime: formatDuration(lang, times.loginTrustSeconds),
  };
}

export type TextPart = { text: string } | { name: ValueName };

/** The parts of a text: plain text, and the names of the values in it. */
export function partsOf(text: string): TextPart[] {
  return text
    .split(PLACEHOLDER)
    .map((part, index) => (index % 2 === 1 ? { name: part as ValueName } : { text: part }))
    .filter((part) => !('text' in part) || part.text !== '');
}

/** The blocks with no line that needs an empty value, and with no heading that has nothing below it. */
export function filledBlocks(blocks: readonly Block[], values: TextValues): Block[] {
  const isFull = (text: string): boolean =>
    placeholdersOf(text).every((name) => values[name as ValueName] !== '');
  const fullItems = (items: readonly Item[]): Item[] =>
    items.filter((item) => isFull(typeof item === 'string' ? item : item.text));
  return blocks
    .flatMap((block): Block[] => {
      if (typeof block === 'string') return isFull(block) ? [block] : [];
      if ('needs' in block) return values[block.needs] !== '' && isFull(block.text) ? [block] : [];
      if ('list' in block) {
        const list = fullItems(block.list);
        return list.length === 0 ? [] : [{ list }];
      }
      if ('steps' in block) return [{ steps: fullItems(block.steps) }];
      if ('questions' in block) {
        return [{ questions: block.questions.filter(({ answer }) => isFull(answer)) }];
      }
      return [block];
    })
    .filter((block, index, all) => {
      const next = all[index + 1];
      const isHeading = (each: Block | undefined): boolean =>
        typeof each === 'object' && 'heading' in each;
      return !isHeading(block) || (next !== undefined && !isHeading(next));
    });
}

export function filledSections(sections: readonly Section[], values: TextValues): Section[] {
  return sections.map((section) => ({ ...section, blocks: filledBlocks(section.blocks, values) }));
}

/** The `tel:` address of an Indian number: a 0 at the start gives way to the country code. */
export function telHref(number: string): string {
  return `tel:+91${number.replace(/\D/g, '').replace(/^0/, '')}`;
}
