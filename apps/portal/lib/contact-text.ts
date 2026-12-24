// The contact details in the texts of the help and policy pages (R1-104). A text has the name of a
// detail, for example `{email}`; the value comes only from site-settings.json. A line with an empty
// value is left out, so a page never has a label without a value or a placeholder.
import type { BoardSettings, Lang } from '@prb/ui';
import type { Block, Item, Section } from './page-texts';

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
export type ContactValues = Readonly<Record<ContactName, string>>;

const PLACEHOLDER = /\{(\w+)\}/g;

/** The names between `{` and `}` in a text. */
export function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '');
}

export function contactValues(settings: BoardSettings, lang: Lang): ContactValues {
  const bn = lang === 'bn';
  return {
    helpline: settings.helpline,
    hours: bn ? settings.hoursBn : settings.hours,
    email: settings.email,
    officePhone: settings.officePhone,
    officeHours: bn ? settings.officeHoursBn : settings.officeHours,
    address: bn ? settings.addressBn : settings.address,
    website: settings.website,
  };
}

export type TextPart = { text: string } | { name: ContactName };

/** The parts of a text: plain text, and the names of the contact details in it. */
export function partsOf(text: string): TextPart[] {
  return text
    .split(PLACEHOLDER)
    .map((part, index) => (index % 2 === 1 ? { name: part as ContactName } : { text: part }))
    .filter((part) => !('text' in part) || part.text !== '');
}

/** The blocks with no line that needs an empty value, and with no heading that has nothing below it. */
export function filledBlocks(blocks: readonly Block[], values: ContactValues): Block[] {
  const isFull = (text: string): boolean =>
    placeholdersOf(text).every((name) => values[name as ContactName] !== '');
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

export function filledSections(sections: readonly Section[], values: ContactValues): Section[] {
  return sections.map((section) => ({ ...section, blocks: filledBlocks(section.blocks, values) }));
}

/** The `tel:` address of an Indian number: a 0 at the start gives way to the country code. */
export function telHref(number: string): string {
  return `tel:+91${number.replace(/\D/g, '').replace(/^0/, '')}`;
}
