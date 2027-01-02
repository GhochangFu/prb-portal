// The texts of the upload step (R1-15 Task 6): the keys in en.json and bn.json.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from '../src/text/index.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');

const ERROR_CODES = [
  'type_not_allowed',
  'too_small',
  'too_large',
  'size_mismatch',
  'checksum_mismatch',
  'wrong_type.pdf',
  'wrong_type.jpeg',
  'unreadable',
  'password_protected',
  'wrong_dimensions',
  'file_missing',
  'source_type',
  'source_small',
  'source_large',
  'upload_expired',
  'too_many_uploads',
  'document_not_needed',
  'draft_changed',
  'drive_not_open',
  'storage_unavailable',
  'network',
  'failed',
];

const KEYS = [
  'upload.stepTitle',
  'upload.specType.jpeg',
  'upload.specType.pdf',
  'upload.specSize',
  'upload.specPixels',
  'upload.tryAgain',
  'upload.done',
  'upload.stepDone',
  'upload.missing',
  'upload.crop.title',
  'upload.crop.help',
  'upload.crop.usePhoto',
  'upload.crop.useSignature',
  'upload.crop.cancel',
  'upload.crop.zoomIn',
  'upload.crop.zoomOut',
  'upload.previewAlt',
  'upload.preparing',
  ...ERROR_CODES.map((code) => `upload.error.${code}`),
];

// FileCheckCode of @prb/files/pure (a fixed list: @prb/ui does not depend on @prb/files).
const FILE_CHECK_CODES = [
  'type_not_allowed',
  'too_small',
  'too_large',
  'size_mismatch',
  'checksum_mismatch',
  'wrong_type',
  'unreadable',
  'password_protected',
  'wrong_dimensions',
  'file_missing',
];

// The new HttpErrorCode values of @prb/http and the key of the text of each.
const HTTP_CODE_KEYS: Readonly<Record<string, string>> = {
  slot_not_found: 'failed',
  upload_not_found: 'failed',
  file_not_found: 'file_missing',
  document_not_needed: 'document_not_needed',
  upload_expired: 'upload_expired',
  file_invalid: 'failed',
  too_many_uploads: 'too_many_uploads',
  storage_unavailable: 'storage_unavailable',
};

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '');

describe('upload texts', () => {
  it('TC-R1-15-59 each upload text is in English and in Bengali', () => {
    for (const key of KEYS) {
      expect(en[key], key).toBeTypeOf('string');
      expect(en[key]?.trim(), key).not.toBe('');
      expect(bn[key], key).toBeTypeOf('string');
      expect(bn[key]?.trim(), key).not.toBe('');
      expect(bn[key], key).toMatch(/[ঀ-৿]/);
      for (const name of placeholders(en[key] ?? '')) {
        expect(bn[key], `${key} {${name}}`).toContain(`{${name}}`);
      }
    }
    expect(
      t('en', 'upload.error.too_small', {
        title: 'photo',
        min: '10',
        max: '50',
        size: '9.9',
      }),
    ).toBe('The photo must be 10 KB to 50 KB. Your file is 9.9 KB.');
    expect(en['upload.specSize']).toBe('{min} KB to {max} KB');
    expect(en['upload.specPixels']).toBe('{width} × {height} pixels');
    expect(en['upload.done']).toBe('{title} is saved, {size}');
    expect(en['upload.missing']).toBe('Add: {title}');
    expect(en['upload.previewAlt']).toBe('{title} that you uploaded');
    // Owner fix 2d: the text of a field while a crop is prepared. Bengali with no Latin letters
    // (the placeholders aside).
    expect(en['upload.preparing']).toBe(
      'Preparing the {title}. Wait until it is ready, then choose again.',
    );
    expect((bn['upload.preparing'] ?? '').replace(/\{\w+\}/g, '')).not.toMatch(/[A-Za-z]/);
    expect(en['upload.error.network']).toBe(
      'The upload stopped. Check your connection and try again.',
    );
  });

  it('TC-R1-15-59 each file check code and each new HTTP error code has a text key', () => {
    for (const code of FILE_CHECK_CODES) {
      const keys = code === 'wrong_type' ? ['wrong_type.pdf', 'wrong_type.jpeg'] : [code];
      for (const key of keys) expect(en[`upload.error.${key}`], key).toBeTypeOf('string');
    }
    for (const [code, key] of Object.entries(HTTP_CODE_KEYS)) {
      expect(en[`upload.error.${key}`], code).toBeTypeOf('string');
    }
  });
});
