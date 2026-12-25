// The fixture texts of R1-104: F_EN, F_BOTH and F_ALL of the test-case file.
import type { PageText, PageTexts, TextName } from '../lib/page-texts.js';
import { committedTexts, TEXT_NAMES } from '../lib/page-texts.js';

export const GATED = [
  'about',
  'website',
  'privacy',
  'terms',
  'hyperlink',
  'copyright',
  'accessibility',
] as const;

export function pathOf(name: (typeof GATED)[number]): string {
  return name === 'about' ? '/about' : `/policies/${name}`;
}

export function approvedText(date: string, prefix: string): PageText {
  return {
    state: 'approved',
    version: '1',
    approvedOn: date,
    intro: [`${prefix} intro`],
    sections: ['a', 'b', 'c', 'd'].map((id) => ({
      id,
      heading: `${prefix} heading ${id}`,
      blocks: [`${prefix} text ${id}`, { list: [`${prefix} item ${id}`] }],
    })),
  };
}

export const DRAFT: PageText = {
  state: 'draft',
  version: '',
  approvedOn: '',
  intro: ['DRAFT-SENTENCE'],
  sections: [],
};

const HELP = committedTexts().help;

function world(entry: (name: TextName) => { en: PageText; bn: PageText }): PageTexts {
  return Object.fromEntries(
    TEXT_NAMES.map((name) => [name, name === 'help' ? HELP : entry(name)]),
  ) as unknown as PageTexts;
}

export const EN_TEXT = approvedText('2027-01-15', 'English');
export const BN_TEXT = approvedText('2027-02-20', 'বাংলা');

export const F_EN = world((name) => ({ en: name === 'privacy' ? EN_TEXT : DRAFT, bn: DRAFT }));
export const F_BOTH = world((name) =>
  name === 'privacy' ? { en: EN_TEXT, bn: BN_TEXT } : { en: DRAFT, bn: DRAFT },
);
export const F_ALL = world(() => ({ en: EN_TEXT, bn: BN_TEXT }));
