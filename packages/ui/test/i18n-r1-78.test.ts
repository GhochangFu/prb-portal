// R1-78: the profile in layout A adds no text key (plan P1). The keys and values of main do not
// change, and each text that the profile uses is in both files of its pair. Guard tests: they pass
// on the tree before R1-78 and stay green.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import { repoDir } from './support/css.js';
import {
  R1_22_KEYS,
  R1_65_KEYS,
  R1_93_KEYS,
  R1_96_KEYS,
  R1_97_ACCOUNT_KEYS,
  R1_97_KEYS,
  R1_105_KEYS,
  R1_116_ACCOUNT_KEYS,
  R1_121_KEYS,
  beforeR197,
  beforeR1104,
  beforeR1153Account,
} from './support/i18n-later.js';

type Messages = Record<string, string>;

function readMessages(path: string): Messages {
  return JSON.parse(readFileSync(join(repoDir, path), 'utf8')) as Messages;
}

const FILES = {
  en: 'packages/ui/i18n/en.json',
  bn: 'packages/ui/i18n/bn.json',
  accountEn: 'apps/portal/i18n/account.en.json',
  accountBn: 'apps/portal/i18n/account.bn.json',
} as const;

/** The SHA-256 of the entries of each file on the branch before the product change of R1-78. */
const MAIN_SHA256: Readonly<Record<keyof typeof FILES, string>> = {
  en: 'd3958476ac8e55ef84547a751886db3dbc3f0d928f4453e75b3688c10405b7fa',
  bn: 'a3da9c06b00f8ffdaaa5f0be694c3f968069e2caecaa1003cf87d6fac37516cb',
  accountEn: '8fbd233aa6bdbbea8d3ddd3191f51e7180dbe67a744dad566137c546a4ce7ae2',
  accountBn: 'bef5d51df715b9e4088085f1383d687d3fe7af47570b5e6e3f44a8fcb1daf6f0',
};

/** The keys of main that the profile uses, other than the keys that start with `profile.`. */
const USED = [
  'field.requiredNote',
  'field.year',
  'frame.category',
  'shell.language',
  'review.change',
  'upload.remove',
  'errsum.one',
  'errsum.many',
];
const USED_ACCOUNT = ['account.contact.changeMobile', 'account.contact.changeEmail'];

const messages = {
  en: readMessages(FILES.en),
  bn: readMessages(FILES.bn),
  accountEn: readMessages(FILES.accountEn),
  accountBn: readMessages(FILES.accountBn),
};

describe('the texts of the profile in layout A', () => {
  it('TC-R1-78-51 the keys and values of main do not change', () => {
    for (const name of Object.keys(FILES) as (keyof typeof FILES)[]) {
      // R1-22, R1-65 and R1-43 keys came later to main (merge of main); they are not keys of main
      // before R1-78.
      const entries = Object.entries(beforeR1104(messages[name]))
        .filter(
          ([key]) =>
            !R1_22_KEYS.includes(key) &&
            !R1_65_KEYS.includes(key) &&
            !R1_93_KEYS.includes(key) &&
            !R1_96_KEYS.includes(key) &&
            !R1_97_KEYS.includes(key) &&
            !R1_105_KEYS.includes(key) &&
            !R1_116_ACCOUNT_KEYS.includes(key) &&
            !R1_121_KEYS.includes(key) &&
            !R1_97_ACCOUNT_KEYS.includes(key),
        )
        .map(beforeR197)
        .map(([key, text]) => [key, beforeR1153Account(text)]);
      expect(createHash('sha256').update(JSON.stringify(entries)).digest('hex'), name).toBe(
        MAIN_SHA256[name],
      );
    }
    expect(checkTranslations(messages.en, messages.bn)).toEqual([]);
    expect(checkTranslations(messages.accountEn, messages.accountBn)).toEqual([]);
    expect(Object.keys(messages.bn).sort()).toEqual(Object.keys(messages.en).sort());
    expect(Object.keys(messages.accountBn).sort()).toEqual(Object.keys(messages.accountEn).sort());
  });

  it('TC-R1-78-51 each text of the profile is in en.json and bn.json', () => {
    const profileKeys = Object.keys(messages.en).filter((key) => key.startsWith('profile.'));
    expect(profileKeys.length).toBeGreaterThan(0);
    for (const key of [...profileKeys, ...USED]) {
      expect(messages.en[key] ?? '', `en ${key}`).not.toBe('');
      expect(messages.bn[key] ?? '', `bn ${key}`).not.toBe('');
    }
    for (const key of USED_ACCOUNT) {
      expect(messages.accountEn[key] ?? '', `account.en ${key}`).not.toBe('');
      expect(messages.accountBn[key] ?? '', `account.bn ${key}`).not.toBe('');
    }
  });
});
