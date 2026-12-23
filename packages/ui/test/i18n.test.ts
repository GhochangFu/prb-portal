import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations, LANGS, t } from '../src/text/index.js';
import { R1_61_OPTION_KEYS } from './support/i18n-later.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');

const BENGALI_LETTER = /[ঀ-৿]/;
const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(value: string): string[] {
  return [...value.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '').sort();
}

describe('translation files', () => {
  it('TC-R1-38-11 (a) the 2 files agree', () => {
    expect(checkTranslations(en, bn)).toEqual([]);
  });

  it('TC-R1-38-11 (b) a missing Bengali key is reported', () => {
    const bnMissing = Object.fromEntries(
      Object.entries(bn).filter(([key]) => key !== 'shell.skip'),
    );
    expect(checkTranslations(en, bnMissing)).toEqual(['bn: missing key shell.skip']);
  });

  it('TC-R1-38-11 (c) an empty Bengali value is reported', () => {
    const bnEmpty = { ...bn, 'shell.menu': '' };
    expect(checkTranslations(en, bnEmpty)).toEqual(['bn: empty value shell.menu']);
  });

  it('TC-R1-38-11 (d) the folder has exactly en.json and bn.json', () => {
    const files = readdirSync(new URL('../i18n/', import.meta.url)).sort();
    expect(files).toEqual(['bn.json', 'en.json']);
    expect(LANGS).toEqual(['en', 'bn']);
  });

  it('TC-R1-38-11 (rules) each other problem of checkTranslations has its line', () => {
    const enX = { a: 'A {n}', b: '', c: 'C', d: 'D' };
    const bnX = { a: 'ক', b: 'খ', c: 'Latin only', d: 'ঘ', e: 'ঙ' };
    expect(checkTranslations(enX, bnX)).toEqual([
      'bn: placeholder {n} missing a',
      'bn: no Bengali letter c',
      'en: empty value b',
      'bn: extra key e',
    ]);
    const allowed = { 'shell.textSmaller': 'A-', 'shell.languageEnglish': 'English' };
    expect(checkTranslations(allowed, allowed)).toEqual([]);
  });

  it('TC-R1-38-11 (latin) no Bengali value has a Latin letter, except the allow list', () => {
    const allow = new Set([
      'shell.textSmaller',
      'shell.textNormal',
      'shell.textLarger',
      'shell.languageEnglish',
      // R1-60: the example names of the legacy signature rule (design §9.1 S) stay in Latin
      // letters: they show the capital and small letters of a longhand signature.
      'upload.signature.exampleA',
      'upload.signature.exampleB',
      // R1-61: the option names stay in English until the translation review (bn = en), and the
      // error text names the option "Others" as the select shows it.
      ...R1_61_OPTION_KEYS,
      'profile.error.religionOther.not_allowed',
      // R1-105: 2 labels show the English label in brackets, because the English SMS and e-mail name
      // it (owner decision); 2 texts show the form of a registration number.
      'contactRequest.link',
      'contactRequest.refuse',
      'contactRequest.field.hint',
      'contactRequest.error.registrationNo',
    ]);
    const latin = Object.entries(bn)
      .filter(([key]) => !allow.has(key))
      .filter(([, value]) => /[A-Za-z]/.test(value.replace(PLACEHOLDER, '')))
      .map(([key]) => key);
    expect(latin).toEqual([]);
    expect(bn['home.title']).toMatch(BENGALI_LETTER);
  });

  it('TC-R1-38-12 the shell words of the mockups, in English and Bengali', () => {
    const rows: [key: string, en: string, bn: string][] = [
      ['shell.skip', 'Skip to main content', 'মূল বিষয়বস্তুতে যান'],
      ['shell.textSize', 'Text size', 'লেখার আকার'],
      ['shell.textSmallerLabel', 'Smaller text', 'লেখা ছোট করুন'],
      ['shell.textNormalLabel', 'Normal text size', 'স্বাভাবিক আকার'],
      ['shell.textLargerLabel', 'Larger text', 'লেখা বড় করুন'],
      ['shell.theme', 'Colour theme', 'রঙের থিম'],
      ['shell.themeLight', 'Standard', 'সাধারণ'],
      ['shell.themeDark', 'Dark', 'গাঢ়'],
      ['shell.themeContrast', 'High contrast', 'উচ্চ কনট্রাস্ট'],
      ['shell.language', 'Language', 'ভাষা'],
      ['shell.display', 'Text size and contrast', 'লেখার আকার ও কনট্রাস্ট'],
      ['shell.board', 'West Bengal Police Recruitment Board', 'পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ'],
      ['shell.menu', 'Menu', 'মেনু'],
      ['shell.logOut', 'Log out', 'লগ আউট'],
      ['shell.logIn', 'Log in', 'লগ ইন'],
      ['shell.signUp', 'Sign up', 'সাইন আপ'],
      ['shell.regNo', 'Reg. no.', 'নিবন্ধন নং'],
      ['shell.textSmaller', 'A-', 'A-'],
      ['shell.textNormal', 'A', 'A'],
      ['shell.textLarger', 'A+', 'A+'],
      ['shell.languageEnglish', 'English', 'English'],
      ['shell.languageBengali', 'বাংলা', 'বাংলা'],
      ['footer.links', 'Help and contact', 'সাহায্য ও যোগাযোগ'],
      ['footer.policies', 'Policies', 'নীতি'],
      ['footer.helpline', 'Helpline', 'হেল্পলাইন'],
      ['footer.linkHelp', 'Help and contact', 'সাহায্য ও যোগাযোগ'],
      ['footer.linkQuery', 'Raise a query', 'প্রশ্ন পাঠান'],
      ['footer.linkFaq', 'FAQs', 'সাধারণ প্রশ্ন'],
      ['footer.linkFeedback', 'Feedback', 'মতামত'],
      ['footer.linkSitemap', 'Sitemap', 'সাইটম্যাপ'],
      ['footer.policyWebsite', 'Website policy', 'ওয়েবসাইট নীতি'],
      ['footer.policyPrivacy', 'Privacy policy', 'গোপনীয়তা নীতি'],
      ['footer.policyTerms', 'Terms of use', 'ব্যবহারের শর্তাবলি'],
      ['footer.policyRefund', 'Refund and cancellation policy', 'ফেরত ও বাতিল নীতি'],
      ['footer.policyHyperlink', 'Hyperlink policy', 'হাইপারলিঙ্ক নীতি'],
      ['footer.policyCopyright', 'Copyright policy', 'কপিরাইট নীতি'],
      ['footer.policyAccessibility', 'Accessibility statement', 'অ্যাক্সেসিবিলিটি বিবৃতি'],
      [
        'footer.owned',
        'Content owned by West Bengal Police Recruitment Board',
        'বিষয়বস্তুর মালিক পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ',
      ],
      ['footer.updated', 'Last updated {date}', 'শেষ হালনাগাদ {date}'],
      ['nav.dashboard', 'Dashboard', 'ড্যাশবোর্ড'],
      ['nav.adverts', 'Advertisements', 'বিজ্ঞপ্তি'],
      ['nav.applications', 'My applications', 'আমার আবেদন'],
      ['nav.admit', 'Admit cards', 'অ্যাডমিট কার্ড'],
      ['nav.profile', 'Profile', 'প্রোফাইল'],
      ['nav.home', 'Home', 'হোম'],
      ['nav.how', 'How to apply', 'কীভাবে আবেদন করবেন'],
      ['nav.faq', 'FAQs', 'সাধারণ প্রশ্ন'],
    ];
    for (const [key, enValue, bnValue] of rows) {
      expect({ key, value: en[key] }).toEqual({ key, value: enValue });
      expect({ key, value: bn[key] }).toEqual({ key, value: bnValue });
    }

    for (const messages of [en, bn]) {
      for (const [key, value] of Object.entries(messages)) {
        expect(key).not.toMatch(/results/i);
        expect(value).not.toMatch(/Results|ফলাফল/);
        expect(value).not.toMatch(/click here/i);
      }
    }
  });

  it('TC-R1-38-13 the words of the form-step frame, with the same placeholders in Bengali', () => {
    const frame: [key: string, en: string][] = [
      ['frame.step1', 'Personal and educational details'],
      ['frame.step2', 'Communication and other details'],
      ['frame.step3', 'Upload photo and signature'],
      ['frame.step4', 'Preview and declaration'],
      ['frame.step5', 'Payment'],
      ['frame.completed', 'Completed'],
      ['frame.inProgress', 'In progress'],
      ['frame.notStarted', 'Not started'],
      ['frame.submitted', 'Submitted'],
      ['frame.next', 'Next: {step}'],
      ['frame.lastStep', 'Last step'],
      ['frame.progress', 'Step {n} of {total}: {step}'],
      ['frame.stepOf', 'Step {n} of {total}'],
      ['frame.stepsLabel', 'Application steps'],
      ['frame.breadcrumb', 'Breadcrumb'],
      ['frame.applicationNo', 'Application no.'],
      ['frame.summaryTitle', 'Your application'],
      ['frame.post', 'Post'],
      ['frame.advtNo', 'Advt. no.'],
      ['frame.category', 'Category'],
      ['frame.fee', 'Fee'],
      ['frame.lastDate', 'Last date: {date}'],
      ['frame.helpTitle', 'Need help?'],
      ['frame.helpline', 'Call the helpline {number}.'],
      ['frame.helpLink', 'Help and contact'],
    ];
    for (const [key, enValue] of frame) {
      expect({ key, value: en[key] }).toEqual({ key, value: enValue });
      const bnValue = bn[key] ?? '';
      expect({ key, bengali: BENGALI_LETTER.test(bnValue) }).toEqual({ key, bengali: true });
      expect({ key, placeholders: placeholders(bnValue) }).toEqual({
        key,
        placeholders: placeholders(enValue),
      });
    }
    expect(t('en', 'frame.next', { step: 'Payment' })).toBe('Next: Payment');
    expect(t('en', 'frame.progress', { n: '2', total: '5', step: 'Payment' })).toBe(
      'Step 2 of 5: Payment',
    );
    expect(t('bn', 'shell.skip')).toBe('মূল বিষয়বস্তুতে যান');
    expect(t('bn', 'footer.updated', { date: '৭ ডিসেম্বর ২০২৬' })).toBe(
      'শেষ হালনাগাদ ৭ ডিসেম্বর ২০২৬',
    );
  });
});
