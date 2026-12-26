import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkDeclared, checkFileFacts, checkStoredBytes, type SlotLimits } from '../src/check.js';
import { BOMB, F1, F2, J, LOCKED_PDF, PDF, PNG, sha } from '../src/test-support/index.js';

// The limits of the photo of TC-R1-15-01.
const PHOTO: SlotLimits = {
  contentTypes: ['image/jpeg'],
  minBytes: 10240,
  maxBytes: 51200,
  widthPx: 138,
  heightPx: 177,
};
const DOCUMENT: SlotLimits = {
  contentTypes: ['application/pdf', 'image/jpeg'],
  minBytes: 102400,
  maxBytes: 307200,
  widthPx: null,
  heightPx: null,
};
const OK = { type: 'image/jpeg', widthPx: 138, heightPx: 177 } as const;

describe('checkFileFacts', () => {
  it('TC-R1-15-56 the limit check gives the codes and the params', () => {
    expect(checkFileFacts(PHOTO, 'image/jpeg', { sizeBytes: 10240, ...OK })).toEqual({ ok: true });
    expect(checkFileFacts(PHOTO, 'image/jpeg', { sizeBytes: 10239, ...OK })).toEqual({
      ok: false,
      code: 'too_small',
      params: { minBytes: 10240, maxBytes: 51200, sizeBytes: 10239 },
    });
    expect(checkFileFacts(PHOTO, 'image/jpeg', { sizeBytes: 51201, ...OK })).toEqual({
      ok: false,
      code: 'too_large',
      params: { minBytes: 10240, maxBytes: 51200, sizeBytes: 51201 },
    });
    expect(
      checkFileFacts(PHOTO, 'image/jpeg', {
        sizeBytes: 20480,
        type: 'image/png',
        widthPx: 138,
        heightPx: 177,
      }),
    ).toEqual({ ok: false, code: 'wrong_type', params: { expected: 'image/jpeg' } });
    expect(checkFileFacts(PHOTO, 'image/jpeg', { sizeBytes: 20480, ...OK, heightPx: 178 })).toEqual(
      {
        ok: false,
        code: 'wrong_dimensions',
        params: { widthPx: 138, heightPx: 178, expectedWidthPx: 138, expectedHeightPx: 177 },
      },
    );
  });

  it('TC-R1-15-56 an image with no size or a side above the limit is unreadable', () => {
    const facts = { sizeBytes: 20480, type: 'image/jpeg' } as const;
    const unreadable = { ok: false, code: 'unreadable', params: {} };
    expect(
      checkFileFacts(PHOTO, 'image/jpeg', { ...facts, widthPx: null, heightPx: null }),
    ).toEqual(unreadable);
    expect(
      checkFileFacts(PHOTO, 'image/jpeg', { ...facts, widthPx: 65000, heightPx: 65000 }),
    ).toEqual(unreadable);
    expect(
      checkFileFacts(PHOTO, 'image/jpeg', { ...facts, widthPx: 138, heightPx: 16385 }),
    ).toEqual(unreadable);
  });

  it('TC-R1-15-56 a document has no pixel rule, and the type must be the expected one', () => {
    const jpeg = { sizeBytes: 204800, type: 'image/jpeg', widthPx: 800, heightPx: 1000 } as const;
    expect(checkFileFacts(DOCUMENT, 'image/jpeg', jpeg)).toEqual({ ok: true });
    const pdf = {
      sizeBytes: 204800,
      type: 'application/pdf',
      widthPx: null,
      heightPx: null,
    } as const;
    expect(checkFileFacts(DOCUMENT, 'application/pdf', pdf)).toEqual({ ok: true });
    expect(checkFileFacts(DOCUMENT, 'application/pdf', { ...pdf, type: 'unknown' })).toEqual({
      ok: false,
      code: 'wrong_type',
      params: { expected: 'application/pdf' },
    });
  });
});

describe('checkDeclared', () => {
  it('TC-R1-15-56 the link request: the type, then the size', () => {
    expect(checkDeclared(PHOTO, { contentType: 'image/jpeg', sizeBytes: 10240 })).toEqual({
      ok: true,
    });
    expect(checkDeclared(PHOTO, { contentType: 'image/jpeg', sizeBytes: 51200 })).toEqual({
      ok: true,
    });
    expect(checkDeclared(PHOTO, { contentType: 'image/jpeg', sizeBytes: 0 })).toMatchObject({
      code: 'too_small',
    });
    expect(checkDeclared(PHOTO, { contentType: 'image/jpeg', sizeBytes: 10239 })).toEqual({
      ok: false,
      code: 'too_small',
      params: { minBytes: 10240, maxBytes: 51200, sizeBytes: 10239 },
    });
    expect(checkDeclared(PHOTO, { contentType: 'image/jpeg', sizeBytes: 51201 })).toEqual({
      ok: false,
      code: 'too_large',
      params: { minBytes: 10240, maxBytes: 51200, sizeBytes: 51201 },
    });
    for (const contentType of ['image/png', 'IMAGE/JPEG', 'image/jpeg; charset=utf-8', '']) {
      expect(checkDeclared(PHOTO, { contentType, sizeBytes: 20480 })).toEqual({
        ok: false,
        code: 'type_not_allowed',
        params: { allowed: ['image/jpeg'] },
      });
    }
    expect(checkDeclared(DOCUMENT, { contentType: 'image/jpeg', sizeBytes: 102400 })).toEqual({
      ok: true,
    });
  });
});

describe('checkStoredBytes', () => {
  const file = F1;
  const expected = { contentType: 'image/jpeg', sha256: sha(file) };

  it('TC-R1-15-56 the stored bytes of a good file are ok', () => {
    expect(checkStoredBytes(PHOTO, expected, file, sha(file))).toEqual({ ok: true });
  });

  it('TC-R1-15-56 F2 with the sha of F1 is a checksum_mismatch with no params', () => {
    expect(F2.length).toBe(F1.length);
    expect(checkStoredBytes(PHOTO, expected, F2, sha(F2))).toEqual({
      ok: false,
      code: 'checksum_mismatch',
      params: {},
    });
  });

  it('TC-R1-15-56 PNG, BOMB and a PDF with no %%EOF', () => {
    const png = PNG(138, 177, 20480);
    expect(checkStoredBytes(PHOTO, { ...expected, sha256: sha(png) }, png, sha(png))).toEqual({
      ok: false,
      code: 'wrong_type',
      params: { expected: 'image/jpeg' },
    });
    expect(checkStoredBytes(PHOTO, { ...expected, sha256: sha(BOMB) }, BOMB, sha(BOMB))).toEqual({
      ok: false,
      code: 'unreadable',
      params: {},
    });
    const pdf = PDF(204800);
    pdf.fill(0x20, pdf.length - 1024);
    const pdfExpected = { contentType: 'application/pdf', sha256: sha(pdf) };
    expect(checkStoredBytes(DOCUMENT, pdfExpected, pdf, sha(pdf))).toEqual({
      ok: false,
      code: 'unreadable',
      params: {},
    });
    const good = PDF(204800);
    expect(
      checkStoredBytes(DOCUMENT, { ...pdfExpected, sha256: sha(good) }, good, sha(good)),
    ).toEqual({ ok: true });
  });

  it('TC-R1-15-56 a JPEG for a document that allows image/jpeg is ok', () => {
    const jpeg = J(800, 1000, 204800);
    const e = { contentType: 'image/jpeg', sha256: sha(jpeg) };
    expect(checkStoredBytes(DOCUMENT, e, jpeg, sha(jpeg))).toEqual({ ok: true });
  });

  it('TC-R1-15-56 the size limits come before the checksum', () => {
    const small = J(138, 177, 10239);
    const e = { contentType: 'image/jpeg', sha256: 'other' };
    expect(checkStoredBytes(PHOTO, e, small, sha(small))).toMatchObject({ code: 'too_small' });
    const big = J(138, 177, 51201);
    expect(checkStoredBytes(PHOTO, e, big, sha(big))).toMatchObject({ code: 'too_large' });
  });

  it('TC-R1-15-56 a wrong pixel size is wrong_dimensions', () => {
    const jpeg = J(138, 178, 20480);
    const e = { contentType: 'image/jpeg', sha256: sha(jpeg) };
    expect(checkStoredBytes(PHOTO, e, jpeg, sha(jpeg))).toMatchObject({
      code: 'wrong_dimensions',
    });
  });
});

describe('the pure entry', () => {
  it('TC-R1-15-56 the files of ./pure have no node: import', () => {
    for (const name of ['pure', 'sniff', 'jpeg-size', 'pdf', 'check']) {
      const text = readFileSync(new URL(`../src/${name}.ts`, import.meta.url), 'utf8');
      expect(text, name).not.toMatch(/from\s+['"]node:/);
    }
  });
});

describe('R1-131 a PDF with a password', () => {
  const limits: SlotLimits = {
    contentTypes: ['application/pdf'],
    minBytes: 1,
    maxBytes: 100_000,
    widthPx: null,
    heightPx: null,
  };
  const check = (bytes: Uint8Array, noPassword?: true) =>
    checkStoredBytes(
      { ...limits, ...(noPassword === undefined ? {} : { noPassword }) },
      { contentType: 'application/pdf', sha256: sha(bytes) },
      bytes,
      sha(bytes),
    );

  it('TC-R1-131-11 a limit with noPassword refuses it; the other limits do not change', () => {
    expect(check(LOCKED_PDF(5000), true)).toEqual({ ok: false, code: 'unreadable', params: {} });
    expect(check(PDF(5000), true)).toEqual({ ok: true });
    expect(check(LOCKED_PDF(5000))).toEqual({ ok: true });
  });

  it('TC-R1-131-11 the entry can be a dictionary; the word in a text is no entry', () => {
    const withText = (text: string) =>
      new TextEncoder().encode(`%PDF-1.7\n${text}\nstartxref\n9\n%%EOF`);
    expect(check(withText('<< /Encrypt<< /Filter /Standard >> >>'), true).ok).toBe(false);
    expect(check(withText('<< /Encrypt\n12 0 R >>'), true).ok).toBe(false);
    expect(check(withText('(How to /Encrypt a file)'), true).ok).toBe(true);
    expect(check(withText('<< /EncryptMetadata 1 0 R >>'), true).ok).toBe(true);
  });
});
