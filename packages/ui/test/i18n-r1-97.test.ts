// R1-97 (Task A0): the page layouts add only new texts. Each old key and value is the same as in
// the tree a38c0352 (before R1-97), and each new key is in the 2 languages. Guard tests: they pass
// while the 2 key lists are empty and stay green when a package adds its keys.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import { repoDir } from './support/css.js';
import { R1_97_ACCOUNT_KEYS, R1_97_KEYS } from './support/i18n-later.js';

type Messages = Record<string, string>;

/** The 2 pairs of files, their new keys and the SHA-256 of their entries at a38c0352. */
const PAIRS = [
  {
    name: 'packages/ui/i18n',
    file: (lang: string) => `packages/ui/i18n/${lang}.json`,
    keys: R1_97_KEYS,
    sha256: {
      en: '7566219b16c85f20a45d5a14e6836a5251f8369e393e7a235cb424241115e51e',
      bn: 'b6a3a328573b32a13d3d68a2c9ec0ad009601ec2665a44d825783837de7229fa',
    },
  },
  {
    name: 'apps/portal/i18n/account',
    file: (lang: string) => `apps/portal/i18n/account.${lang}.json`,
    keys: R1_97_ACCOUNT_KEYS,
    sha256: {
      en: '8fbd233aa6bdbbea8d3ddd3191f51e7180dbe67a744dad566137c546a4ce7ae2',
      bn: 'bef5d51df715b9e4088085f1383d687d3fe7af47570b5e6e3f44a8fcb1daf6f0',
    },
  },
] as const;

/** Data of the sample and words that no new text may have. */
const FORBIDDEN = ['2027', '২০২৭', 'EFR', '49', '৪৯', 'Results', 'ফলাফল'];

function readMessages(path: string): Messages {
  return JSON.parse(readFileSync(join(repoDir, path), 'utf8')) as Messages;
}

function placeholdersOf(text: string): string[] {
  return (text.match(/\{\w+\}/g) ?? []).sort();
}

describe('the texts of R1-97', () => {
  for (const pair of PAIRS) {
    const en = readMessages(pair.file('en'));
    const bn = readMessages(pair.file('bn'));

    it(`TC-R1-97-41 no old text changes, and each new key is in en and bn (${pair.name})`, () => {
      for (const [lang, messages] of [
        ['en', en],
        ['bn', bn],
      ] as const) {
        const old = Object.entries(messages).filter(([key]) => !pair.keys.includes(key));
        expect(createHash('sha256').update(JSON.stringify(old)).digest('hex'), lang).toBe(
          pair.sha256[lang],
        );
      }
      expect(checkTranslations(en, bn)).toEqual([]);
      expect(new Set(pair.keys).size).toBe(pair.keys.length);
      for (const key of pair.keys) {
        const [enText, bnText] = [en[key] ?? '', bn[key] ?? ''];
        expect(enText, `en ${key}`).not.toBe('');
        expect(bnText, `bn ${key}`).toMatch(/[\u0985-\u09B9\u09CE\u09DC-\u09DF]/);
        expect(placeholdersOf(bnText), key).toEqual(placeholdersOf(enText));
        for (const text of [enText, bnText]) {
          for (const word of FORBIDDEN) expect(text, key).not.toContain(word);
          expect(text.toLowerCase(), key).not.toContain('click here');
        }
      }
    });
  }
});
