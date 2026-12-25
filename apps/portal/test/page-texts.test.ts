// R1-104: the texts of the help and policy pages, their approval state and their gaps.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSiteSettings } from '@prb/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { partsOf, textValues } from '../lib/text-values.js';
import {
  committedTexts,
  gapsOf,
  lastUpdatedOf,
  loadTexts,
  type PageText,
  publicPages,
  shownText,
  TEXT_NAMES,
} from '../lib/page-texts.js';
import { showDrafts, textSettings } from '../lib/portal-env.js';
import {
  BN_TEXT,
  DRAFT,
  EN_TEXT,
  F_ALL,
  F_BOTH,
  F_EN,
  GATED,
  pathOf,
} from './page-texts-fixtures.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const TEXTS = committedTexts();
const ALL_JSON = JSON.stringify(TEXTS);

/** The committed texts with 1 changed text of the privacy policy. */
function withPrivacy(en: unknown, bn: unknown = DRAFT): unknown {
  return { ...TEXTS, privacy: { en, bn } };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the state of the texts', () => {
  it('TC-R1-104-03 the policies and About us are drafts in the 2 languages', () => {
    expect([...TEXT_NAMES].sort()).toEqual(['help', ...GATED].sort());
    for (const name of GATED) {
      expect(TEXTS[name].en.state, name).toBe('draft');
      expect(TEXTS[name].bn.state, name).toBe('draft');
    }
    // The owner decided that the help page is public (brief, "Rules"). Its Bengali text is a draft.
    expect(TEXTS.help.en.state).toBe('approved');
    expect(TEXTS.help.bn.state).toBe('draft');
    expect(publicPages(TEXTS, false)).toEqual([]);
  });

  it('TC-R1-104-04 an approved text needs a real date and a version', () => {
    expect(() => loadTexts(withPrivacy(EN_TEXT))).not.toThrow();
    expect(() => loadTexts(withPrivacy(DRAFT))).not.toThrow();
    const without = (name: keyof PageText): unknown =>
      Object.fromEntries(Object.entries(EN_TEXT).filter(([key]) => key !== name));
    for (const [text, field] of [
      [without('approvedOn'), 'approvedOn'],
      [{ ...EN_TEXT, approvedOn: '' }, 'approvedOn'],
      [{ ...EN_TEXT, approvedOn: '2027-02-30' }, 'approvedOn'],
      [{ ...EN_TEXT, version: '' }, 'version'],
      [{ ...EN_TEXT, state: 'Approved' }, 'state'],
      [without('state'), 'state'],
      [{ ...EN_TEXT, intro: [], sections: [] }, 'sections'],
      [{ ...EN_TEXT, sections: [{ id: 'a', heading: 'A', blocks: [{ html: 'x' }] }] }, 'sections'],
      [{ ...EN_TEXT, sections: [EN_TEXT.sections[0], EN_TEXT.sections[0]] }, 'sections'],
      [{ ...EN_TEXT, intro: ['Call {unknown}'] }, 'intro'],
    ] as const) {
      expect(() => loadTexts(withPrivacy(text)), JSON.stringify(text).slice(0, 80)).toThrow(
        new RegExp(`^page text privacy en: ${field} `),
      );
    }
  });

  it('TC-R1-104-07 in production only an approved text shows', () => {
    const shown = shownText(F_EN, 'privacy', 'en', false);
    expect(shown).toEqual({ text: EN_TEXT, lang: 'en', draft: false, englishOnly: false });
    for (const name of ['terms', 'about'] as const) {
      for (const lang of ['en', 'bn'] as const) {
        expect(shownText(F_EN, name, lang, false)).toBeUndefined();
      }
    }
    expect(publicPages(F_EN, false)).toEqual(['privacy']);
    expect(publicPages(F_ALL, false)).toEqual(GATED);
  });

  it('TC-R1-104-10 Bengali can be approved only when English is approved', () => {
    expect(() => loadTexts(withPrivacy(DRAFT, BN_TEXT))).toThrow(/^page text privacy bn: state /);
    expect(() => loadTexts(withPrivacy(EN_TEXT, BN_TEXT))).not.toThrow();
  });

  it('TC-R1-104-36 the footer has the approval date of the text that shows', () => {
    const general = '2026-12-24';
    const date = (path: string, texts = F_BOTH): string =>
      lastUpdatedOf(path, texts, false, general);
    expect(date('/policies/privacy')).toBe('2027-01-15');
    expect(date('/policies/privacy?x=1')).toBe('2027-01-15');
    expect(date('/bn/policies/privacy')).toBe('2027-02-20');
    expect(date('/bn/policies/privacy', F_EN)).toBe('2027-01-15');
    expect(date('/help')).toBe(TEXTS.help.en.approvedOn);
    for (const path of ['/', '/sitemap', '/policies/terms', '/policies/refund', '/policies/x/y']) {
      expect(lastUpdatedOf(path, F_BOTH, false, 'GENERAL'), path).toBe('GENERAL');
    }
    expect(lastUpdatedOf('/policies/constructor', F_BOTH, true, 'GENERAL')).toBe('GENERAL');
  });
});

describe('the development setting', () => {
  it('TC-R1-104-16 only 1 shows the drafts, and another value is an error', () => {
    vi.stubEnv('NODE_ENV', 'development');
    for (const [value, on] of [
      [undefined, false],
      ['0', false],
      ['1', true],
    ] as const) {
      vi.stubEnv('PORTAL_SHOW_DRAFTS', value);
      expect(showDrafts(), String(value)).toBe(on);
    }
    for (const value of ['', 'true', 'yes']) {
      vi.stubEnv('PORTAL_SHOW_DRAFTS', value);
      expect(() => showDrafts(), value).toThrow('PORTAL_SHOW_DRAFTS must be 0 or 1');
    }
    expect(shownText(TEXTS, 'privacy', 'en', false)).toBeUndefined();
    expect(shownText(TEXTS, 'privacy', 'bn', true)).toMatchObject({
      lang: 'en',
      draft: true,
      englishOnly: true,
    });
    expect(shownText(F_EN, 'privacy', 'en', true)).toMatchObject({ draft: false });
  });

  it('TC-R1-104-19 production refuses the setting, and no image or example sets it', () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const value of [undefined, '0']) {
      vi.stubEnv('PORTAL_SHOW_DRAFTS', value);
      expect(showDrafts()).toBe(false);
    }
    for (const value of ['1', 'true']) {
      vi.stubEnv('PORTAL_SHOW_DRAFTS', value);
      expect(() => showDrafts()).toThrow(/^PORTAL_SHOW_DRAFTS must /);
    }
    const lines = execFileSync(
      'git',
      [
        'grep',
        '-hE',
        'PORTAL_SHOW_DRAFTS *[=:]',
        '--',
        '.env.example',
        '.github',
        'infra',
        '*Dockerfile*',
      ],
      { cwd: root, encoding: 'utf8' },
    )
      .trim()
      .split('\n');
    expect(lines).toEqual(['# PORTAL_SHOW_DRAFTS=0']);
  });
});

describe('the gaps and the content', () => {
  it('TC-R1-104-20 an approved text with a gap is refused', () => {
    for (const gap of ['[GAP: x]', '[number]', '[gap: x]']) {
      for (const change of [
        { intro: [`Write to ${gap}.`] },
        { sections: [{ id: 'a', heading: gap, blocks: ['x'] }] },
        { sections: [{ id: 'a', heading: 'A', blocks: [{ list: [{ label: 'x', text: gap }] }] }] },
        {
          sections: [
            { id: 'a', heading: 'A', blocks: [{ questions: [{ question: gap, answer: 'x' }] }] },
          ],
        },
      ]) {
        const text = { ...EN_TEXT, ...change };
        expect(() => loadTexts(withPrivacy(text))).toThrow(/^page text privacy en: gap /);
        expect(() => loadTexts(withPrivacy({ ...text, state: 'draft' }))).not.toThrow();
      }
    }
    expect(() =>
      loadTexts(withPrivacy({ ...EN_TEXT, intro: ['Araksha (5th floor)'] })),
    ).not.toThrow();
  });

  it('TC-R1-104-22 the open gaps are the 6 gaps that wait for the Board', () => {
    expect(gapsOf(TEXTS)).toEqual([
      'help en: The question "I do not have my old mobile number or e-mail address any more.": the accepted proof',
      'website en: [GAP: English or Bengali]',
      'privacy en: [GAP: name or post, e-mail, telephone]',
      'hyperlink en: [GAP: web address]',
      'copyright en: [GAP: officer or post]',
      'accessibility en: [GAP: result and date, after the check]',
    ]);
  });

  it('TC-R1-104-23 the contact details are only in the settings file', () => {
    const { helpline, officePhone, email, address } = loadSiteSettings();
    const numbers = `${helpline} / ${officePhone}`.split(' / ');
    expect(numbers).toHaveLength(4);
    const filesWith = (text: string): string[] => {
      try {
        const args = ['grep', '-lF', '--untracked', '-e', text, '--', 'apps', 'packages'];
        return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim().split('\n');
      } catch {
        return []; // git grep ends with 1 when it finds nothing
      }
    };
    for (const text of [...numbers, ...numbers.map((n) => n.replaceAll(' ', '')), email]) {
      const allowed = ['packages/ui/site-settings.json'];
      expect(allowed, text).toEqual(expect.arrayContaining(filesWith(text)));
    }
    expect(filesWith(numbers[0] ?? '')).toEqual(['packages/ui/site-settings.json']);
    // The tests of packages/ui have the address since R1-38. There is no new copy.
    expect(filesWith(address.split(' (')[0] ?? '')).toEqual([
      'packages/ui/site-settings.json',
      'packages/ui/src/fixtures/sample.ts',
    ]);
  });

  it('TC-R1-104-28 no text about refund, payment or a fact of a drive', () => {
    for (const word of ['refund', 'payment', 'fees?', 'pay', 'paid']) {
      expect(ALL_JSON).not.toMatch(new RegExp(`\\b${word}\\b`, 'i'));
    }
    for (const word of ['ফেরত', 'পেমেন্ট', '₹', 'EFR', 'wbp_', 'kp_', 'Advt']) {
      expect(ALL_JSON).not.toContain(word);
    }
    // The Bengali word for a fee, as a whole word: also before a full stop, a comma or a quote.
    const fee = /(?<![\p{L}\p{M}])ফি(?![\p{L}\p{M}])/u;
    for (const text of ['ফি।', 'ফি, x', '(ফি)', '"ফি"', 'ফি ']) expect(text).toMatch(fee);
    expect('অফিস').not.toMatch(fee);
    expect(ALL_JSON).not.toMatch(fee);
    // The code and the advertisement number of each drive.
    const drives = readdirSync(`${root}/drives`, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    );
    const facts = drives.flatMap(({ name }) =>
      readdirSync(`${root}/drives/${name}`)
        .filter((file) => /^v\d+\.json$/.test(file))
        .flatMap((file) => {
          const drive = readFileSync(`${root}/drives/${name}/${file}`, 'utf8');
          return [name, /"advertisementNo": "([^"]+)"/.exec(drive)?.[1] ?? ''];
        }),
    );
    expect(facts.length).toBeGreaterThan(5);
    for (const fact of facts) {
      expect(fact).not.toBe('');
      expect(ALL_JSON.toLowerCase()).not.toContain(fact.toLowerCase());
    }
    const help = JSON.stringify([TEXTS.help.en.sections, TEXTS.help.bn.sections]);
    expect(help).not.toMatch(/\b20\d\d\b/);
    expect(help).not.toMatch(
      /\b(January|February|March|April|June|July|August|September|October|November|December)\b/,
    );
  });

  it('TC-R1-104-29 no note of the draft document is in a text', () => {
    // No test can search for the name of another product: the repository must not have such a name.
    for (const part of [
      'Note, not on the page',
      'legal officer',
      'old portal text',
      'draft document',
      'We wrote',
    ]) {
      expect(ALL_JSON.toLowerCase()).not.toContain(part.toLowerCase());
    }
  });

  it('TC-R1-104-35 no section and no question of the start texts is lost', () => {
    const headings = (name: keyof typeof TEXTS): string[] =>
      TEXTS[name].en.sections.map((section) => section.heading);
    expect(headings('about')).toEqual([
      'How the Board started',
      'Posts that we recruit for',
      'What we do',
      'About this portal',
      'Beware of fraud',
      'Our office',
    ]);
    expect(headings('privacy')).toEqual([
      'Our promise',
      'Data that we collect',
      'Why we use it',
      'Who can see it',
      'How we protect it',
      'How long we keep it',
      'Cookies',
      'Your rights',
      'Changes of this policy',
    ]);
    expect(headings('copyright')).toEqual(['What you can do', 'What needs permission']);
    expect(TEXTS.help.en.sections.map((section) => section.id)).toEqual([
      'information',
      'query',
      'feedback',
      'how',
      'faq',
    ]);
    const blocks = TEXTS.help.en.sections.flatMap((section) => section.blocks);
    const faq = TEXTS.help.en.sections.at(-1)?.blocks ?? [];
    const groups = faq.map((block) => {
      if (typeof block === 'object' && 'heading' in block) return block.heading;
      return typeof block === 'object' && 'questions' in block ? block.questions.length : 0;
    });
    expect(groups).toEqual([
      ...['Account and log-in', 8],
      ...['Mobile number and e-mail address', 3],
      ...['Profile', 7],
      ...['Application', 10],
      ...['Photograph, signature and documents', 4],
    ]);
    const steps = blocks.flatMap((b) => (typeof b === 'object' && 'steps' in b ? b.steps : []));
    expect(steps).toHaveLength(7);
    // The start texts, with no note and no mark of Markdown.
    const start = readFileSync(
      `${root}/docs/superpowers/plans/items/R1-104-help-policy-pages.texts.md`,
      'utf8',
    );
    const chapter = (title: string): string[] =>
      (start.split(`. ${title}\n`)[1]?.split('\n## ')[0] ?? '')
        .split('\n')
        .filter((line) => line !== '' && !line.startsWith('>'));
    const questions = blocks.flatMap((b) =>
      typeof b === 'object' && 'questions' in b ? b.questions.map((q) => q.question) : [],
    );
    const names = groups.filter((group) => typeof group === 'string');
    expect(questions).toEqual(
      chapter('Frequently asked questions')
        .filter((line) => line.startsWith('### '))
        .map((line) => line.slice(4))
        .filter((line) => !names.includes(line)),
    );
    // Each word of the 7 texts, in the same order.
    const values = textValues(loadSiteSettings(), textSettings(), 'en');
    const words = (value: unknown): string => {
      if (typeof value === 'string') return value;
      if (Array.isArray(value)) return value.map(words).join(' ');
      const { label } = value as Record<string, unknown>;
      const text = Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !['id', 'needs', 'label'].includes(key))
        .map(([, part]) => words(part))
        .join(' ');
      return typeof label === 'string' ? `${label}: ${text}` : text;
    };
    const titles = {
      about: 'About us',
      website: 'Website policy',
      privacy: 'Privacy policy',
      terms: 'Terms of use',
      hyperlink: 'Hyperlink policy',
      copyright: 'Copyright policy',
      accessibility: 'Accessibility statement',
    };
    for (const name of GATED) {
      const { intro, sections } = TEXTS[name].en;
      const text = partsOf(words([intro, sections]))
        .map((part) => ('name' in part ? values[part.name] : part.text))
        .join('');
      const expected = chapter(titles[name])
        .map((line) => line.replace(/^(- |### )/, '').replaceAll('`', ''))
        .join(' ');
      expect(expected.length, name).toBeGreaterThan(200);
      expect(text.trim(), name).toBe(expected);
      expect(pathOf(name)).toMatch(/^\//);
      expect(gapsOf({ ...TEXTS }).join('\n')).not.toMatch(/^(terms|about) /m);
      expect(TEXTS[name].en.intro.length, name).toBeGreaterThan(0);
    }
  });
});
