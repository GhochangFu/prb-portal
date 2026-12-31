// R1-97 (Task A0): the page layouts add only new texts. Each old key and value is the same as in
// the tree a38c0352 (before R1-97), and each new key is in the 2 languages. Guard tests: they pass
// while the 2 key lists are empty and stay green when a package adds its keys.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import { repoDir } from './support/css.js';
import {
  R1_105_KEYS,
  R1_116_ACCOUNT_KEYS,
  R1_121_KEYS,
  R1_97_ACCOUNT_KEYS,
  R1_97_DASH_KEYS,
  R1_97_EDIT_KEYS,
  R1_97_HOME_KEYS,
  R1_97_KEYS,
  beforeR197,
  beforeR1103,
  beforeR1153Account,
  beforeR1104,
} from './support/i18n-later.js';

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
  const messages = JSON.parse(readFileSync(join(repoDir, path), 'utf8')) as Messages;
  // R1-103 came later: it adds keys and removes 1 text of the home page.
  if (path.startsWith('packages/ui/')) return beforeR1103(messages);
  // R1-153 changes the words of the Madhyamik card in 1 text of the account.
  return Object.fromEntries(
    Object.entries(messages).map(([key, text]) => [key, beforeR1153Account(text)]),
  );
}

function placeholdersOf(text: string): string[] {
  return (text.match(/\{\w+\}/g) ?? []).sort();
}

/** The English texts of the home page (plan table "Texts" and the sample), in the order of the file. */
const HOME_EN: Messages = {
  'home.hero.title': 'Apply for West Bengal Police recruitment',
  'home.hero.lead':
    'Make one account, fill your profile one time, and use it for every advertisement of the Board.',
  'home.hero.dashboard': 'Go to your dashboard',
  'home.open.heading': 'Open advertisements',
  'home.open.pill': 'Open now',
  'home.open.lastDate': 'Last date',
  'home.open.timeLeft': 'Time left',
  'home.open.fee': 'Application fee',
  'home.open.edit': 'Edit window',
  'home.open.see': 'See the advertisement',
  'home.open.seeLogIn': 'Log in to see the advertisement',
  'home.open.unavailable':
    'The list of advertisements is not available now. Try again in a few minutes.',
  'home.soon.heading': 'Opens soon',
  'home.soon.opens': 'Opens on {date}',
  'home.fee.none': 'No fee',
  'home.fee.range': '{min} to {max}, by category',
  'home.edit.range': '{from} to {to}',
  'timeLeft.day': '1 day',
  'timeLeft.days': '{n} days',
  'timeLeft.hour': '1 hour',
  'timeLeft.hours': '{n} hours',
  'timeLeft.minute': '1 minute',
  'timeLeft.minutes': '{n} minutes',
  'timeLeft.underMinute': 'less than 1 minute',
  'home.steps.heading': 'How to apply',
  'home.steps.1.title': 'Sign up',
  'home.steps.2.title': 'Fill your profile',
  'home.steps.3.title': 'Fill the application',
  'home.steps.4.title': 'Submit and download',
  'home.steps.1.body': 'Verify your mobile number and your email ID.',
  'home.steps.2.body': 'Personal details, address, education and language.',
  'home.steps.3.body': 'Answer the questions and upload your documents.',
  'home.steps.4.body': 'Keep the PDF and your application number.',
  'home.steps.4.bodyFee': 'Pay the fee first. Then keep the PDF and your application number.',
  'home.steps.4.bodyFeeSome':
    'Pay the fee first, if there is one for you. Then keep the PDF and your application number.',
  'home.ready.heading': 'Keep these ready',
  'home.ready.photo': 'Photograph',
  'home.ready.signature': 'Signature',
  'home.ready.documents': 'Certificates',
  'home.ready.image': '{format}, {min} to {max}, {width} x {height} {unit}',
  'home.ready.file': '{format}, {min} to {max}',
  'home.ready.noRule': 'The advertisement gives the file sizes.',
  'home.notices.heading': 'Notices',
  'home.notices.none': 'There is no notice now.',
  'home.notices.unavailable': 'The notices are not available now.',
  'home.notice.open': 'Applications are open: {name}',
  'home.notice.near': 'The last date is near: {name}. Apply by {date}.',
  'home.notice.edit': 'The edit window is open: {name}',
  'home.notice.version': 'A new version of the advertisement is published: {name}',
  'home.search.label': 'Search in the notices',
  'home.search.clear': 'Clear the search',
  'home.search.none': 'No notice has "{query}".',
  'home.search.count1': '1 notice',
  'home.search.count': '{n} notices',
};

/** The English texts of the dashboard (plan Task B2), in the order of the file. */
const DASH_EN: Messages = {
  'dashboard.next.heading': 'Finish your {name} application',
  'dashboard.next.continue': 'Continue application',
  'dashboard.next.progress': '{done} of {total} steps',
  'dashboard.next.nextStep': 'Next: {step}',
  'dashboard.next.profile': 'Your profile is not complete',
  'dashboard.next.profileAction': 'Complete your profile',
  'dashboard.next.edit': 'The edit window of your application is open',
  'dashboard.next.start': 'Start an application: {name}',
  'dashboard.next.adverts': 'See the advertisements of the Board',
  'dashboard.next.unavailable': 'Your next step is not available now. Try again in a few minutes.',
  'dashboard.next.noProgress':
    'Your progress is not available now. You can continue your application.',
  'dashboard.tile.lastDate': 'Last date to apply',
  'dashboard.tile.timeLeft': '{time} left',
  'dashboard.tile.profile': 'Profile',
  'dashboard.tile.profileCount': '{done} of {total}',
  'dashboard.tile.profileNote': 'sections complete',
  'dashboard.tile.applications': 'My applications',
  'dashboard.tile.applicationsCount': '{drafts} draft, {submitted} submitted',
  'dashboard.tile.admit': 'Admit cards',
  'dashboard.tile.noDate': 'No date now',
  'dashboard.tile.unavailable': 'Not available now',
  'dashboard.apps.heading': 'Applications',
  'dashboard.apps.seeAll': 'See all',
  'dashboard.apps.advertisement': 'Advertisement',
  'dashboard.apps.date': 'Date',
  'dashboard.apps.status': 'Status',
  'dashboard.apps.unavailable':
    'Your applications are not available now. Try again in a few minutes.',
  'dashboard.dates.heading': 'Important dates',
  'dashboard.dates.lastDate': 'Last date to apply: {name}',
  'dashboard.dates.lastDateFee': 'Last date to pay the fee: {name}',
  'dashboard.dates.editWindow': 'Edit window: {name}',
  'dashboard.dates.none': 'There is no date now.',
  'dashboard.dates.unavailable': 'The dates are not available now. Try again in a few minutes.',
};

/** The texts of a drive with an edit window (owner answer Q10), in the order of the file. */
const EDIT_EN: Messages = {
  'preview.lockEdit.one':
    'After you submit, you can change some answers 1 time, only in this period: {from} to {to}.',
  'preview.lockEdit.many':
    'After you submit, you can change some answers up to {count} times, only in this period: {from} to {to}.',
  'preview.lockEdit.fields': 'Answers that you can change: {fields}.',
  'submit.lockedEdit':
    'You submitted this application. You can change some answers only in the edit window.',
};

/** The texts of the live password rule at sign-up (plan Task D0), in the order of the file. */
const ACCOUNT_EN: Messages = {
  'account.password.rule.length': 'At least {min} characters',
  'account.password.rule.met': 'Met',
  'account.password.rule.notMet': 'Not met yet',
  'account.password.rule.announce': 'The password has {min} characters or more.',
};

describe('the texts of R1-97', () => {
  for (const pair of PAIRS) {
    const en = readMessages(pair.file('en'));
    const bn = readMessages(pair.file('bn'));

    it(`TC-R1-97-41 no old text changes, and each new key is in en and bn (${pair.name})`, () => {
      for (const [lang, messages] of [
        ['en', en],
        ['bn', bn],
      ] as const) {
        // R1-105 came later.
        const old = Object.entries(beforeR1104(messages))
          .filter(
            ([key]) =>
              !pair.keys.includes(key) &&
              !R1_105_KEYS.includes(key) &&
              !R1_116_ACCOUNT_KEYS.includes(key) &&
              !R1_121_KEYS.includes(key),
          )
          .map(beforeR197);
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

  it('TC-R1-97-41 (keys of A) the home page has each key of the plan, in order, in the 2 files', () => {
    expect(R1_97_HOME_KEYS).toEqual(Object.keys(HOME_EN));
    const en = readMessages('packages/ui/i18n/en.json');
    const bn = readMessages('packages/ui/i18n/bn.json');
    const isHome = (key: string): boolean => R1_97_HOME_KEYS.includes(key);
    expect(Object.fromEntries(Object.entries(en).filter(([key]) => isHome(key)))).toEqual(HOME_EN);
    expect(Object.keys(en).filter(isHome)).toEqual(R1_97_HOME_KEYS);
    expect(Object.keys(bn).filter(isHome)).toEqual(R1_97_HOME_KEYS);
  });

  it('TC-R1-97-58 (keys of B) the dashboard has each key of the plan, in order, in the 2 files', () => {
    expect(R1_97_DASH_KEYS).toEqual(Object.keys(DASH_EN));
    // In R1_97_KEYS: TC-R1-97-41 checks the languages, the placeholders and the forbidden words.
    expect(R1_97_KEYS).toEqual([...R1_97_HOME_KEYS, ...R1_97_DASH_KEYS, ...R1_97_EDIT_KEYS]);
    const en = readMessages('packages/ui/i18n/en.json');
    const bn = readMessages('packages/ui/i18n/bn.json');
    const isDash = (key: string): boolean => R1_97_DASH_KEYS.includes(key);
    expect(Object.fromEntries(Object.entries(en).filter(([key]) => isDash(key)))).toEqual(DASH_EN);
    expect(Object.keys(en).filter(isDash)).toEqual(R1_97_DASH_KEYS);
    expect(Object.keys(bn).filter(isDash)).toEqual(R1_97_DASH_KEYS);
    // Each number comes from the data, so no text has a digit (for example a fixed 6 steps).
    for (const key of R1_97_DASH_KEYS) {
      expect(`${en[key] ?? ''} ${bn[key] ?? ''}`, key).not.toMatch(/[0-9০-৯]/);
    }
    // No promise of an SMS: no data exists for it.
    for (const key of R1_97_DASH_KEYS) expect(en[key], key).not.toMatch(/\bSMS\b/i);
  });

  it('TC-R1-97-71 (keys of C) the texts of a drive with an edit window, in order, in the 2 files', () => {
    expect(R1_97_EDIT_KEYS).toEqual(Object.keys(EDIT_EN));
    const en = readMessages('packages/ui/i18n/en.json');
    const bn = readMessages('packages/ui/i18n/bn.json');
    const isEdit = (key: string): boolean => R1_97_EDIT_KEYS.includes(key);
    expect(Object.fromEntries(Object.entries(en).filter(([key]) => isEdit(key)))).toEqual(EDIT_EN);
    expect(Object.keys(bn).filter(isEdit)).toEqual(R1_97_EDIT_KEYS);
    // The 2 texts of the limit have 1 meaning in the 2 languages: a period, never "cannot".
    for (const key of ['preview.lockEdit.one', 'preview.lockEdit.many']) {
      expect(bn[key], key).toContain('{from} থেকে {to}');
      expect(bn[key], key).not.toContain('পারবেন না');
      expect(en[key], key).not.toContain('cannot');
    }
  });

  it('TC-R1-97-86 (keys of D) the account files have each key of the password rule, in order', () => {
    expect(R1_97_ACCOUNT_KEYS).toEqual(Object.keys(ACCOUNT_EN));
    const en = readMessages('apps/portal/i18n/account.en.json');
    const bn = readMessages('apps/portal/i18n/account.bn.json');
    const isNew = (key: string): boolean => R1_97_ACCOUNT_KEYS.includes(key);
    expect(Object.fromEntries(Object.entries(en).filter(([key]) => isNew(key)))).toEqual(
      ACCOUNT_EN,
    );
    expect(Object.keys(en).filter(isNew)).toEqual(R1_97_ACCOUNT_KEYS);
    expect(Object.keys(bn).filter(isNew)).toEqual(R1_97_ACCOUNT_KEYS);
    // The number comes from PASSWORD_MIN, so no text has a digit.
    for (const key of R1_97_ACCOUNT_KEYS) {
      expect(`${en[key] ?? ''} ${bn[key] ?? ''}`, key).not.toMatch(/[0-9০-৯]/);
    }
  });
});
