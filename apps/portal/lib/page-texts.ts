// The texts of the help and policy pages (R1-104) and their approval state. A text is a JSON file of
// content/texts with the 2 languages. It is data: it has no HTML and no link, and React writes each
// value as text. In production only an approved text shows; a draft gives 404 and no link to it.
import { type GatedPage, type Lang, LANGS, POLICY_SLUGS, PORTAL_ROUTES, langOfPath } from '@prb/ui';
import about from '../content/texts/about.json' with { type: 'json' };
import accessibility from '../content/texts/accessibility.json' with { type: 'json' };
import copyright from '../content/texts/copyright.json' with { type: 'json' };
import help from '../content/texts/help.json' with { type: 'json' };
import hyperlink from '../content/texts/hyperlink.json' with { type: 'json' };
import privacy from '../content/texts/privacy.json' with { type: 'json' };
import terms from '../content/texts/terms.json' with { type: 'json' };
import website from '../content/texts/website.json' with { type: 'json' };
import { CONTACT_NAMES, type ContactName, placeholdersOf } from './contact-text';

export type TextName = 'help' | GatedPage;

/** An entry of a list: a text, or a text after a bold label. */
export type Item = string | { label: string; text: string };

export interface Question {
  question: string;
  answer: string;
}

/**
 * A part of a section. A string is a paragraph. `needs`: the paragraph shows only when the Board gave
 * this contact detail.
 */
export type Block =
  | string
  | { text: string; needs: ContactName }
  | { heading: string }
  | { list: readonly Item[] }
  | { steps: readonly Item[] }
  | { questions: readonly Question[] };

export interface Section {
  /** The anchor of the section. */
  id: string;
  heading: string;
  blocks: readonly Block[];
}

export interface PageText {
  state: 'draft' | 'approved';
  /** The version that was approved. A draft can have none. */
  version: string;
  /** The day of the approval, `YYYY-MM-DD`. Empty for a draft. */
  approvedOn: string;
  /** Points that wait for the Board and that the text leaves out. */
  openGaps?: readonly string[];
  /** The blocks before the first section. */
  intro: readonly Block[];
  sections: readonly Section[];
}

export type PageTexts = Readonly<Record<TextName, Readonly<Record<Lang, PageText>>>>;

/** The pages with an approval state, in the order of the footer. */
export const GATED_PAGES: readonly GatedPage[] = ['about', ...POLICY_SLUGS];
export const TEXT_NAMES: readonly TextName[] = ['help', ...GATED_PAGES];

/** `[GAP: …]` and each other text in square brackets, such as `[number]`. */
const GAP = /\[[^\]]*\]/g;

type Fields = Readonly<Record<string, unknown>>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function hasOnly(value: unknown, names: readonly string[]): value is Fields {
  return isFields(value) && Object.keys(value).sort().join() === [...names].sort().join();
}

function isList(value: unknown, isEntry: (entry: unknown) => boolean): boolean {
  return Array.isArray(value) && value.length > 0 && value.every(isEntry);
}

function isItem(value: unknown): boolean {
  return isText(value) || (hasOnly(value, ['label', 'text']) && Object.values(value).every(isText));
}

function isBlock(value: unknown): value is Block {
  if (isText(value)) return true;
  if (hasOnly(value, ['heading'])) return isText(value.heading);
  if (hasOnly(value, ['list'])) return isList(value.list, isItem);
  if (hasOnly(value, ['steps'])) return isList(value.steps, isItem);
  if (hasOnly(value, ['text', 'needs'])) {
    return isText(value.text) && CONTACT_NAMES.some((name) => name === value.needs);
  }
  return (
    hasOnly(value, ['questions']) &&
    isList(
      value.questions,
      (entry) => hasOnly(entry, ['question', 'answer']) && Object.values(entry).every(isText),
    )
  );
}

function isSection(value: unknown): value is Section {
  return (
    hasOnly(value, ['id', 'heading', 'blocks']) &&
    typeof value.id === 'string' &&
    /^[a-z][a-z0-9-]*$/.test(value.id) &&
    isText(value.heading) &&
    isList(value.blocks, isBlock)
  );
}

/** True for a day of the calendar, `YYYY-MM-DD`. */
function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Each string of a part of a text. */
function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(stringsOf);
}

function gapsIn(text: PageText): string[] {
  return stringsOf([text.intro, text.sections]).flatMap((part) => part.match(GAP) ?? []);
}

/** The first problem of a text, with the name of its field; no problem gives undefined. */
function problemOf(value: unknown): string | undefined {
  if (!isFields(value)) return 'state is required';
  const { state, version, approvedOn, openGaps, intro, sections } = value;
  if (state !== 'draft' && state !== 'approved') return 'state must be draft or approved';
  if (typeof version !== 'string') return 'version must be a text';
  if (typeof approvedOn !== 'string') return 'approvedOn must be a day';
  if (openGaps !== undefined && !isList(openGaps, isText))
    return 'openGaps must be a list of texts';
  if (!Array.isArray(intro) || !intro.every(isBlock)) return 'intro has a wrong block';
  if (!Array.isArray(sections) || !sections.every(isSection)) return 'sections has a wrong part';
  const ids = sections.map((section) => section.id);
  if (new Set(ids).size !== ids.length) return 'sections has an id 2 times';
  for (const [field, part] of [
    ['intro', intro],
    ['sections', sections],
  ] as const) {
    const names = stringsOf(part).flatMap(placeholdersOf);
    const unknown = names.find((name) => !CONTACT_NAMES.some((known) => known === name));
    if (unknown !== undefined) return `${field} has the unknown placeholder {${unknown}}`;
  }
  if (state === 'draft') return undefined;
  if (!isDay(approvedOn)) return 'approvedOn must be a day (YYYY-MM-DD) for an approved text';
  if (version === '') return 'version is required for an approved text';
  if (intro.length + sections.length === 0) return 'sections must not be empty';
  const [gap] = gapsIn({ state, version, approvedOn, intro, sections });
  return gap === undefined ? undefined : `gap ${gap} in an approved text`;
}

/**
 * Checks the texts and returns them. A problem throws an error with the name of the text, the
 * language and the field, so a wrong state never counts as approved. Bengali can be approved only
 * when English is approved: thus the language link never goes from a page to a 404 page.
 */
export function loadTexts(raw: unknown): PageTexts {
  const texts = isFields(raw) ? raw : {};
  for (const name of TEXT_NAMES) {
    const entry = texts[name];
    const languages = isFields(entry) ? entry : {};
    for (const lang of LANGS) {
      const problem = problemOf(languages[lang]);
      if (problem !== undefined) throw new Error(`page text ${name} ${lang}: ${problem}`);
    }
    const { en, bn } = languages as Record<Lang, PageText>;
    if (bn.state === 'approved' && en.state !== 'approved') {
      throw new Error(`page text ${name} bn: state is approved, but the English text is a draft`);
    }
  }
  return texts as PageTexts;
}

const COMMITTED = loadTexts({
  help,
  about,
  website,
  privacy,
  terms,
  hyperlink,
  copyright,
  accessibility,
});

/** The texts of the repository. */
export function committedTexts(): PageTexts {
  return COMMITTED;
}

export interface ShownText {
  text: PageText;
  /** The language of the text. */
  lang: Lang;
  draft: boolean;
  /** True on a Bengali page that shows the English text. */
  englishOnly: boolean;
}

/**
 * The text that a page shows in a language, or undefined (404). A Bengali page shows the English text
 * until the Bengali text is approved. `drafts` (development only) also shows a draft.
 */
export function shownText(
  texts: PageTexts,
  name: TextName,
  lang: Lang,
  drafts: boolean,
): ShownText | undefined {
  const { en, bn } = texts[name];
  const canShow = (text: PageText): boolean =>
    text.state === 'approved' || (drafts && text.intro.length + text.sections.length > 0);
  if (lang === 'bn' && canShow(bn)) {
    return { text: bn, lang: 'bn', draft: bn.state === 'draft', englishOnly: false };
  }
  if (!canShow(en)) return undefined;
  return { text: en, lang: 'en', draft: en.state === 'draft', englishOnly: lang === 'bn' };
}

/** The pages with an approval state that a visitor can open now, for the footer and the sitemap. */
export function publicPages(texts: PageTexts, drafts: boolean): GatedPage[] {
  return GATED_PAGES.filter((name) => shownText(texts, name, 'en', drafts) !== undefined);
}

/** The path of the page of a text. */
export function pathOfText(name: TextName): string {
  return name === 'help' || name === 'about' ? PORTAL_ROUTES[name] : PORTAL_ROUTES.policy(name);
}

/** The date of the footer: the approval date of the text that the page shows, else `general`. */
export function lastUpdatedOf(
  path: string,
  texts: PageTexts,
  drafts: boolean,
  general: string,
): string {
  const lang = langOfPath(path);
  const pathname = path.split(/[?#]/, 1)[0] ?? '';
  const rest = lang === 'bn' ? pathname.slice('/bn'.length) : pathname;
  const name = TEXT_NAMES.find((each) => pathOfText(each) === rest);
  const shown = name === undefined ? undefined : shownText(texts, name, lang, drafts);
  return shown === undefined || shown.draft ? general : shown.text.approvedOn;
}

/** Each point that waits for the Board: `<text> <language>: <gap>`. */
export function gapsOf(texts: PageTexts): string[] {
  return TEXT_NAMES.flatMap((name) =>
    LANGS.flatMap((lang) => {
      const text = texts[name][lang];
      return [...(text.openGaps ?? []), ...gapsIn(text)].map((gap) => `${name} ${lang}: ${gap}`);
    }),
  );
}
