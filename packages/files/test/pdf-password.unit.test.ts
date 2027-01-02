// R1-174: a PDF that needs a password to open. The encrypted PDFs come from another program (see
// test-support/encrypted-pdf.ts); the damaged and the hostile PDFs are made here.
import { describe, expect, it } from 'vitest';
import { checkStoredFile } from '../src/check-stored.js';
import type { SlotLimits } from '../src/check.js';
import { needsPassword } from '../src/pdf-password.js';
import { isEncryptedPdf } from '../src/pdf.js';
import { ENCRYPTED_PDF, PDF, sha, type EncryptedKind } from '../src/test-support/index.js';

const REVISIONS = [2, 3, 4, 5, 6] as const;
const MB_2 = 2 * 1024 * 1024;

const textOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');
const bytesOf = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'latin1'));

/** The PDF with a correct startxref after a change of its text. */
function withXref(text: string): Uint8Array {
  const at = text.lastIndexOf('\nxref\n') + 1;
  return bytesOf(text.replace(/startxref\n\d+/, `startxref\n${String(at)}`));
}

/** An encrypted PDF with a changed text. The change must change something. */
function edited(
  revision: (typeof REVISIONS)[number],
  kind: EncryptedKind,
  from: RegExp | string,
  to: string | ((found: string) => string),
): Uint8Array {
  const before = textOf(ENCRYPTED_PDF(revision, kind));
  const after = before.replace(from, typeof to === 'string' ? () => to : to);
  expect(after).not.toBe(before);
  return withXref(after);
}

/** A PDF with these objects (from number 1) and these entries of the trailer. */
function pdfOf(objects: readonly string[], trailer: string): Uint8Array {
  const body = objects.map((text, i) => `${String(i + 1)} 0 obj\n${text}\nendobj\n`).join('');
  return withXref(
    `%PDF-1.7\n${body}xref\n0 1\n0000000000 65535 f \ntrailer\n<< ${trailer} >>\nstartxref\n0\n%%EOF`,
  );
}

const CATALOG = '<< /Type /Catalog /Pages 2 0 R >>';
const PAGES = '<< /Type /Pages /Kids [] /Count 0 >>';

describe('R1-174 a PDF that needs a password', () => {
  it.each(REVISIONS)('TC-R1-174-01 revision %i with a user password does not open', (revision) => {
    expect(needsPassword(ENCRYPTED_PDF(revision, 'user'))).toBe(true);
    expect(needsPassword(ENCRYPTED_PDF(revision, 'user', 150_000))).toBe(true);
  });

  it.each(REVISIONS)('TC-R1-174-02 revision %i with only an owner password opens', (revision) => {
    const file = ENCRYPTED_PDF(revision, 'owner');
    expect(isEncryptedPdf(file)).toBe(true);
    expect(needsPassword(file)).toBe(false);
    expect(needsPassword(ENCRYPTED_PDF(revision, 'owner', 150_000))).toBe(false);
  });

  it('TC-R1-174-03 a cross-reference stream in place of a trailer', () => {
    expect(textOf(ENCRYPTED_PDF('6s', 'user'))).not.toContain('trailer');
    expect(needsPassword(ENCRYPTED_PDF('6s', 'user'))).toBe(true);
    expect(needsPassword(ENCRYPTED_PDF('6s', 'owner'))).toBe(false);
  });

  it('TC-R1-174-04 a PDF with no encryption opens, also with the word in its content', () => {
    expect(needsPassword(PDF(5000))).toBe(false);
    const content = '(How to write /Encrypt 5 0 R and trailer << /Encrypt 5 0 R /Root 1 0 R >>)';
    const objects = [CATALOG, PAGES, `<< /Length 74 >>\nstream\n${content}\nendstream`];
    const withText = pdfOf(objects, '/Size 4 /Root 1 0 R');
    expect(isEncryptedPdf(withText)).toBe(true);
    expect(needsPassword(withText)).toBe(false);
    for (const entry of ['/EncryptMetadata 9 0 R', '/Encrypt null']) {
      expect(needsPassword(pdfOf([CATALOG, PAGES], `/Root 1 0 R ${entry}`)), entry).toBe(false);
    }
  });

  it('TC-R1-174-12 a valid PDF in a rare form is not refused (code review)', () => {
    // A reference to a null object is the same as no entry.
    const nullObject = pdfOf([CATALOG, PAGES, 'null'], '/Root 1 0 R /Encrypt 3 0 R');
    expect(needsPassword(nullObject)).toBe(false);
    // The trailer has an error, and only the content has the word.
    const content = '<< /Title (see /Encrypt 5 0 R) >>';
    for (const entry of ['/Foo bar', '/A --5', '/ID [<zz>]']) {
      const plain = pdfOf([CATALOG, PAGES, content], `/Root 1 0 R ${entry}`);
      expect(needsPassword(plain), entry).toBe(false);
      const locked = pdfOf([CATALOG, PAGES, content], `/Root 1 0 R /Encrypt 5 0 R ${entry}`);
      expect(needsPassword(locked), entry).toBe(true);
    }
    for (const kind of ['owner', 'user'] as const) {
      // A later text looks like the object of the dictionary.
      const twice = edited(4, kind, /startxref\n/, '%6 0 obj << /A 1 >>\nstartxref\n');
      expect(needsPassword(twice), kind).toBe(kind === 'user');
      // The first ID is an object of its own.
      const id = /\/ID \[ ?(<[0-9a-f]*>)/.exec(textOf(ENCRYPTED_PDF(4, kind)))?.[1] ?? '';
      const apart = bytesOf(
        textOf(edited(4, kind, /\/ID \[ ?<[0-9a-f]*>/, '/ID [ 77 0 R')).replace(
          'startxref\n',
          `77 0 obj ${id} endobj\nstartxref\n`,
        ),
      );
      expect(needsPassword(apart), kind).toBe(kind === 'user');
    }
  });

  it('TC-R1-174-05 a damaged or unknown encryption dictionary is refused', () => {
    const damaged: readonly (readonly [string, Uint8Array])[] = [
      ['no object', edited(4, 'owner', '/Encrypt 6 0 R', '/Encrypt 99 0 R')],
      ['a number', edited(4, 'owner', '/Encrypt 6 0 R', '/Encrypt 7')],
      ['an object that is no dictionary', edited(4, 'owner', /6 0 obj\n<</, '6 0 obj\n[ <<')],
      ['the end is missing', edited(4, 'owner', /\/V 4 >>/, '/V 4')],
      ['no /U', edited(4, 'owner', /\/U </, '/X <')],
      ['no /U, revision 6', edited(6, 'owner', /\/U </, '/X <')],
      ['a short /U, revision 6', edited(6, 'owner', /\/U <[^>]*>/, '/U <00112233>')],
      ['a short /O', edited(3, 'owner', /\/O <[^>]*>/, '/O <00112233>')],
      ['a wrong type of /P', edited(3, 'owner', /\/P -\d+/, '/P /Name')],
      ['no /P', edited(3, 'owner', /\/P -\d+/, '')],
      ['another /O', edited(3, 'owner', /\/O <..../, '/O <0000')],
      ['revision 7', edited(6, 'owner', '/R 6', '/R 7')],
      ['no revision', edited(6, 'owner', '/R 6', '')],
      ['version 3', edited(3, 'owner', '/V 2', '/V 3')],
      ['version 6', edited(6, 'owner', '/V 5', '/V 6')],
      ['no filter', edited(4, 'owner', '/Filter /Standard', '')],
    ];
    for (const [name, file] of damaged) expect(needsPassword(file), name).toBe(true);
  });

  it('TC-R1-174-06 a handler with a certificate is refused', () => {
    const dictionary =
      '<< /Filter /Adobe.PubSec /SubFilter /adbe.pkcs7.s5 /V 4 /R 4 /Length 128 /P -4 >>';
    const file = pdfOf([CATALOG, PAGES, dictionary], '/Root 1 0 R /Encrypt 3 0 R');
    expect(needsPassword(file)).toBe(true);
  });

  it('TC-R1-174-07 a wrong startxref: the search finds the newest trailer', () => {
    for (const revision of [4, '6s'] as const) {
      for (const offset of ['0', '7', '99999999', '-5', '']) {
        const lost = (kind: EncryptedKind): Uint8Array =>
          bytesOf(
            textOf(ENCRYPTED_PDF(revision, kind)).replace(/startxref\n\d+/, `startxref\n${offset}`),
          );
        const name = `${String(revision)} "${offset}"`;
        expect(needsPassword(lost('user')), name).toBe(true);
        expect(needsPassword(lost('owner')), name).toBe(false);
      }
    }
    // No trailer can be read: only the entry as text decides.
    const broken = (entry: string): Uint8Array =>
      bytesOf(`%PDF-1.7\ntrailer\n<< /Root 1 0 R ${entry} /ID [ <00\nstartxref\n9\n%%EOF`);
    expect(needsPassword(broken('/Encrypt 6 0 R'))).toBe(true);
    expect(needsPassword(broken('/Size 4'))).toBe(false);
  });

  it('TC-R1-174-08 the other forms that the format allows', () => {
    // A text string in place of hex: each byte as an octal escape, or raw with the needed escapes.
    const bytesIn = (found: string): number[] => [
      ...Buffer.from(/<([0-9a-f]*)>/.exec(found)?.[1] ?? '', 'hex'),
    ];
    const octal = (found: string): string =>
      `/U (${bytesIn(found)
        .map((byte) => `\\${byte.toString(8).padStart(3, '0')}`)
        .join('')})`;
    const raw = (found: string): string =>
      `/U (${bytesIn(found)
        .map((byte) => {
          const char = String.fromCharCode(byte);
          if (char === '\r') return '\\r';
          return '()\\'.includes(char) ? `\\${char}` : char;
        })
        .join('')})`;
    const direct = (kind: EncryptedKind): Uint8Array => {
      const dictionary = /6 0 obj\n(<<.*>>)\nendobj/s.exec(textOf(ENCRYPTED_PDF(4, kind)))?.[1];
      return edited(4, kind, '/Encrypt 6 0 R', `/Encrypt ${dictionary ?? ''}`);
    };
    for (const revision of REVISIONS) {
      for (const form of [octal, raw]) {
        expect(needsPassword(edited(revision, 'owner', /\/U <[0-9a-f]*>/, form))).toBe(false);
        expect(needsPassword(edited(revision, 'user', /\/U <[0-9a-f]*>/, form))).toBe(true);
      }
    }
    expect(needsPassword(direct('owner'))).toBe(false);
    expect(needsPassword(direct('user'))).toBe(true);
    const forms: readonly (readonly [RegExp | string, string | ((found: string) => string)])[] = [
      // The same 32 bits as a positive number.
      [/\/P -\d+/, (found) => `/P ${String(2 ** 32 + Number(found.slice(3)))}`],
      ['/Encrypt 6 0 R', '/Encr#79pt 6 0 R'],
      ['/Encrypt 6 0 R', '/Encrypt % a comment )>>\r\n 6 0 R'],
      ['/V 4', '/V 4 /Nested << /A [ 1 (b \\( ( c ) \\\n d) true ] /B null /C .5 >>'],
    ];
    for (const [from, to] of forms) {
      expect(needsPassword(edited(4, 'owner', from, to)), String(from)).toBe(false);
      expect(needsPassword(edited(4, 'user', from, to)), String(from)).toBe(true);
    }
    // A missing /ID is an empty ID: the key is another one, so this file does not open.
    expect(needsPassword(edited(4, 'owner', /\/ID \[[^\]]*\]/, ''))).toBe(true);
    // Revision 6 does not use the ID.
    expect(needsPassword(edited(6, 'owner', /\/ID \[[^\]]*\]/, ''))).toBe(false);
  });

  it('TC-R1-174-09 a hostile PDF of 2 MB gets an answer in a short time', () => {
    const head = '%PDF-1.7\n';
    const filled = (part: string, end = ''): string =>
      head + part.repeat(Math.ceil((MB_2 - head.length - end.length) / part.length)) + end;
    const trailer = 'trailer << /Root 1 0 R /Encrypt 12 0 R >>\nstartxref\n0\n%%EOF';
    const hostile: readonly (readonly [string, string])[] = [
      ['trailers', filled('trailer<<')],
      ['trailers with a long text', filled('trailer<</A(')],
      ['names of a cross-reference stream', filled('/XRef ')],
      ['objects of a cross-reference stream', filled('1 0 obj<</Type/XRef/A[')],
      ['objects with the number', filled('12 0 obj<<', trailer)],
      ['deep arrays', filled('[', trailer)],
      ['a deep dictionary', `${head}12 0 obj ${'<</A'.repeat(500_000)}\n${trailer}`],
      ['a deep text', `${head}12 0 obj <</U ${'('.repeat(MB_2)}\n${trailer}`],
      ['digits', filled('1', trailer)],
      ['digits and spaces', filled('12 0 ', trailer)],
      ['spaces after the number', `${head}12${' '.repeat(MB_2)}\n${trailer}`],
      ['the entry and spaces', `${head}/Encrypt${' '.repeat(MB_2)}`],
      ['the entry and digits', `${head}/Encrypt ${'1'.repeat(MB_2)}`],
      [
        'each value as an object',
        filled(
          '12 0 obj<</V 1 0 R/R 2 0 R/P 3 0 R/O 4 0 R/U 5 0 R/Filter 6 0 R/CF 7 0 R/Length 8 0 R>>',
          trailer,
        ),
      ],
      ['a loop', `${head}12 0 obj 12 0 R endobj\n${trailer}`],
      ['startxref words', filled('startxref 9 ')],
    ];
    for (const [name, text] of hostile) {
      const bytes = bytesOf(text);
      const start = performance.now();
      expect(needsPassword(bytes), name).toBeTypeOf('boolean');
      expect(performance.now() - start, name).toBeLessThan(2000);
    }
    expect(needsPassword(new Uint8Array(0))).toBe(false);
  });

  it('TC-R1-174-13 a small PDF cannot use each limit at the same time (security review)', () => {
    const source = textOf(ENCRYPTED_PDF(6, 'owner'));
    const owner = /\/O (<[0-9a-f]+>)/.exec(source)?.[1] ?? '';
    const user = /\/U (<[0-9a-f]+>)/.exec(source)?.[1] ?? '';
    // Each value is an object of its own, so each one needs a search.
    const values: readonly (readonly [string, string])[] = [
      ['Filter', '/Standard'],
      ['V', '5'],
      ['R', '6'],
      ['P', '-4'],
      ['O', owner],
      ['U', user],
      ['Length', '256'],
      ['EncryptMetadata', 'true'],
    ];
    const entries = values.map(([key], i) => `/${key} ${String(20 + i)} 0 R`).join('');
    const objects = values.map(([, value], i) => `${String(20 + i)} 0 obj ${value} endobj\n`);
    const honest = `12 0 obj<<${entries}>>endobj\n${objects.join('')}`;
    const end = 'trailer<</Root 1 0 R/Encrypt 12 0 R>>\n';
    const start = '\nstartxref\n0\n%%EOF';
    expect(needsPassword(bytesOf(`%PDF-1.7\n${honest}${end}${start}`))).toBe(false);

    // Each false object and each false trailer starts a comment, and all of them read the same long text.
    const numbers = [12, ...values.map((_, i) => 20 + i)];
    const decoys = numbers.map((number) => `${String(number)} 0 obj[%`).join('');
    const body = `\n${'/'.repeat(66_000)}`;
    const trailers = 'trailer[%'.repeat(63) + '1 0 obj[%/XRef '.repeat(64) + body;
    const hostile = `%PDF-1.7\n${honest}${decoys.repeat(15)}${body}\n${end}${trailers}${start}`;
    expect(hostile.length).toBeLessThan(300 * 1024);
    const bytes = bytesOf(hostile);
    const from = performance.now();
    needsPassword(bytes);
    expect(performance.now() - from).toBeLessThan(500);
  });
});

describe('R1-174 the check of a stored file', () => {
  const limits: SlotLimits = {
    contentTypes: ['application/pdf'],
    minBytes: 1000,
    maxBytes: 100_000,
    widthPx: null,
    heightPx: null,
  };
  const check = (bytes: Uint8Array, slot: SlotLimits = limits, digest = sha(bytes)) =>
    checkStoredFile(slot, { contentType: 'application/pdf', sha256: sha(bytes) }, bytes, digest);

  it('TC-R1-174-10 a document: only a PDF that needs a password is password_protected', () => {
    const user = ENCRYPTED_PDF(6, 'user');
    expect(check(user)).toEqual({ ok: false, code: 'password_protected', params: {} });
    expect(check(ENCRYPTED_PDF(6, 'owner'))).toEqual({ ok: true });
    expect(check(PDF(5000))).toEqual({ ok: true });
    // The other checks come first.
    expect(check(user, limits, sha(PDF(5000)))).toMatchObject({ code: 'checksum_mismatch' });
    expect(check(user, { ...limits, minBytes: 50_000 })).toMatchObject({ code: 'too_small' });
  });

  it('TC-R1-174-10 the official PDF keeps its rule and its code', () => {
    const official: SlotLimits = { ...limits, noPassword: true };
    for (const kind of ['user', 'owner'] as const) {
      expect(check(ENCRYPTED_PDF(4, kind), official), kind).toEqual({
        ok: false,
        code: 'unreadable',
        params: {},
      });
    }
    expect(check(PDF(5000), official)).toEqual({ ok: true });
  });
});
