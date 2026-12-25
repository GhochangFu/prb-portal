// R1-85: the texts of the upload in the edit window. The item changes 1 text and adds no key: the
// upload row uses the texts of the upload step. The Bengali text is a draft for the Bengali reader
// of the Board.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

/** The texts of the upload step that the edit page uses. */
const USED = [
  'upload.missing',
  'upload.docs.caption',
  'upload.docs.notUploaded',
  'upload.docs.uploaded',
  'upload.chooseFile',
  'upload.replace',
  'upload.done',
];

describe('the texts of the upload in the edit window', () => {
  it('TC-R1-85-24 the document text says what to do, in 2 languages; the used texts are there', () => {
    const en = readMessages('en');
    const bn = readMessages('bn');
    expect(en['edit.error.document']).toBe(
      'This change needs a document. Upload it, then save your changes.',
    );
    // The old text said that the change is not possible.
    expect(bn['edit.error.document']).toBe(
      'এই পরিবর্তনের জন্য একটি নথি লাগবে। নথিটি আপলোড করুন, তারপর আপনার পরিবর্তন সংরক্ষণ করুন।',
    );
    expect(bn['edit.error.document']).toBe(bn['edit.error.document']?.normalize('NFC'));
    for (const key of USED) {
      expect(en[key], key).toBeTruthy();
      expect(bn[key], key).toBeTruthy();
    }
    expect(checkTranslations(en, bn)).toEqual([]);
  });
});
