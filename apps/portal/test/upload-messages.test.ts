// The texts of the upload error codes, with the limits in KB.
import { describe, expect, it } from 'vitest';
import { uploadErrorText } from '../components/apply/upload/messages.js';

const KB = 1024;
const PHOTO = {
  contentTypes: ['image/jpeg'],
  minBytes: 10 * KB,
  maxBytes: 50 * KB,
  widthPx: 138,
  heightPx: 177,
};
const CODES = [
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

describe('the upload error texts', () => {
  it('TC-R1-15-59 (portal) each code has a text with the limits in KB', () => {
    const context = { title: 'photo', limits: PHOTO, sizeBytes: 10137 };
    expect(uploadErrorText('en', 'too_small', context)).toBe(
      'The photo must be 10 KB to 50 KB. Your file is 9.9 KB.',
    );
    expect(uploadErrorText('en', 'too_large', { ...context, sizeBytes: 60 * KB })).toBe(
      'The photo must be 10 KB to 50 KB. Your file is 60 KB.',
    );
    expect(uploadErrorText('en', 'wrong_type', { ...context, expected: 'application/pdf' })).toBe(
      'This file is not a PDF.',
    );
    expect(uploadErrorText('en', 'wrong_type', { ...context, expected: 'image/jpeg' })).toBe(
      'This file is not a JPEG image.',
    );
    expect(uploadErrorText('en', 'wrong_dimensions', context)).toBe(
      'The picture must be 138 × 177 pixels.',
    );
  });

  it('TC-R1-174-31 a PDF that needs a password has its own text', () => {
    const context = { title: 'Caste certificate', limits: PHOTO };
    expect(uploadErrorText('en', 'password_protected', context)).toBe(
      'This PDF has a password. Upload a copy that opens without a password.',
    );
    expect(uploadErrorText('bn', 'password_protected', context)).toBe(
      'এই পিডিএফে পাসওয়ার্ড আছে। পাসওয়ার্ড ছাড়া খোলে এমন একটি কপি আপলোড করুন।',
    );
  });

  it('TC-R1-15-59 (portal) the size never shows the limit that it breaks', () => {
    const big = { title: 'photo', limits: PHOTO, sizeBytes: 51201 };
    expect(uploadErrorText('en', 'too_large', big)).toBe(
      'The photo must be 10 KB to 50 KB. Your file is 50.1 KB.',
    );
    const small = { title: 'photo', limits: PHOTO, sizeBytes: 10 * KB - 1 };
    expect(uploadErrorText('en', 'too_small', small)).toBe(
      'The photo must be 10 KB to 50 KB. Your file is 9.9 KB.',
    );
  });

  it('TC-R1-97-71 (submitted) a file after the submit: the lock of the drive, with or without an edit', () => {
    const context = { title: 'photo', limits: PHOTO };
    expect(uploadErrorText('en', 'application_submitted', context)).toBe(
      'You submitted this application. You cannot change it.',
    );
    expect(uploadErrorText('en', 'application_submitted', { ...context, editLater: true })).toBe(
      'You submitted this application. You can change some answers only in the edit window.',
    );
  });

  it('TC-R1-15-59 (portal) an unknown code gives the text of failed', () => {
    const context = { title: 'photo', limits: PHOTO };
    const failed = uploadErrorText('en', 'failed', context);
    expect(failed).toBe('The upload failed. Try again.');
    expect(uploadErrorText('en', 'no_such_code', context)).toBe(failed);
    expect(uploadErrorText('bn', 'no_such_code', context)).toBe(
      uploadErrorText('bn', 'failed', context),
    );
  });

  it('TC-R1-15-59 (portal) each code in bn has Bengali letters and no empty text', () => {
    const context = { title: 'ছবি', limits: PHOTO, sizeBytes: 10137, expected: 'application/pdf' };
    for (const code of CODES) {
      expect(uploadErrorText('bn', code, context)).toMatch(/[ঀ-৿]/u);
      expect(uploadErrorText('en', code, context)).not.toBe('');
    }
    expect(uploadErrorText('bn', 'too_small', context)).toContain('৯.৯');
  });
});
