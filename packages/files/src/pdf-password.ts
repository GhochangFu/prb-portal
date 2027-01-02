// R1-174: does a PDF need a password to open? An encrypted PDF can have only an owner password: then
// it opens with the empty user password and limits print, copy or change. So the check reads the
// encryption dictionary and tests the empty user password (ISO 32000-1 §7.6.3, ISO 32000-2 §7.6.4).
// A dictionary that is missing, damaged or of another handler counts as "needs a password".
//
// The bytes come from a candidate and can be hostile: each search and each parse has a fixed limit,
// all the parses together too, each repeat of a regular expression that can start at many places has a maximum, and no stream is
// decompressed. The hashes and RC4 are parts of the PDF format. They protect nothing in the portal.
// Not in the entry ./pure: it uses node:crypto.
import { createCipheriv, createHash } from 'node:crypto';
import { isEncryptedPdf } from './pdf.js';

/** The longest dictionary (the real ones are below 2 KB). */
const MAX_VALUE_LENGTH = 65_536;
/** All that 1 check reads value by value. The other limits cannot multiply above it. */
const MAX_TOTAL_LENGTH = 262_144;
const MAX_DEPTH = 16;
/** The places that the search of a lost trailer reads, for each form of a trailer. */
const MAX_TRAILERS = 64;
/** The places with the same object number that are read, from the last one. */
const MAX_OBJECTS = 16;
/** A cross-reference stream: the text from its "obj" to its /XRef. */
const XREF_HEAD_LENGTH = 4096;

class PdfName {
  constructor(readonly name: string) {}
}
class PdfRef {
  constructor(
    readonly number: number,
    readonly generation: number,
  ) {}
}
type PdfDictionary = ReadonlyMap<string, PdfValue>;
/** A text string is latin1: 1 character for each byte. */
type PdfValue = null | boolean | number | string | PdfName | PdfRef | PdfValue[] | PdfDictionary;

class DamagedPdf extends Error {}

const SPACE = /[\0\t\n\f\r ]/;
const DELIMITER = /[\0\t\n\f\r ()<>[\]{}/%]/;
const ESCAPES: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

/** Reads 1 value from a position. It throws DamagedPdf at the end of the text that it gets. */
class ValueReader {
  readonly #text: string;
  #at = 0;

  constructor(text: string) {
    this.#text = text;
  }

  /** The characters that are read until now. */
  get used(): number {
    return this.#at;
  }

  read(depth = 0): PdfValue {
    if (depth > MAX_DEPTH) throw new DamagedPdf();
    this.#skipSpace();
    const char = this.#peek();
    if (char === '/') return this.#name();
    if (char === '(') return this.#literal();
    if (char === '[') return this.#array(depth);
    if (char === '<') return this.#take('<<') ? this.#dictionary(depth) : this.#hex();
    return this.#word();
  }

  #peek(): string {
    const char = this.#text[this.#at];
    if (char === undefined) throw new DamagedPdf();
    return char;
  }

  #next(): string {
    const char = this.#peek();
    this.#at += 1;
    return char;
  }

  #take(token: string): boolean {
    if (!this.#text.startsWith(token, this.#at)) return false;
    this.#at += token.length;
    return true;
  }

  #match(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.#at;
    const found = pattern.exec(this.#text);
    if (found !== null) this.#at = pattern.lastIndex;
    return found;
  }

  #skipSpace(): void {
    for (;;) {
      const char = this.#peek();
      if (char === '%') this.#match(/[^\r\n]*/y);
      else if (SPACE.test(char)) this.#at += 1;
      else return;
    }
  }

  #name(): PdfName {
    this.#at += 1;
    const start = this.#at;
    while (!DELIMITER.test(this.#peek())) this.#at += 1;
    const name = this.#text
      .slice(start, this.#at)
      .replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    return new PdfName(name);
  }

  #array(depth: number): PdfValue[] {
    this.#at += 1;
    const values: PdfValue[] = [];
    for (;;) {
      this.#skipSpace();
      if (this.#take(']')) return values;
      values.push(this.read(depth + 1));
    }
  }

  #dictionary(depth: number): PdfDictionary {
    const entries = new Map<string, PdfValue>();
    for (;;) {
      this.#skipSpace();
      if (this.#take('>>')) return entries;
      if (this.#peek() !== '/') throw new DamagedPdf();
      const { name } = this.#name();
      entries.set(name, this.read(depth + 1));
    }
  }

  #hex(): string {
    this.#at += 1;
    let digits = '';
    for (let char = this.#next(); char !== '>'; char = this.#next()) {
      if (/[0-9a-f]/i.test(char)) digits += char;
      else if (!SPACE.test(char)) throw new DamagedPdf();
    }
    // A missing last digit is 0.
    return Buffer.from(digits.length % 2 === 0 ? digits : `${digits}0`, 'hex').toString('latin1');
  }

  #literal(): string {
    this.#at += 1;
    let text = '';
    let open = 1;
    for (;;) {
      const char = this.#next();
      if (char === '\\') {
        text += this.#escape();
        continue;
      }
      if (char === '(') open += 1;
      if (char === ')') open -= 1;
      if (open === 0) return text;
      text += char;
    }
  }

  #escape(): string {
    const octal = this.#match(/[0-7]{1,3}/y);
    if (octal !== null) return String.fromCharCode(parseInt(octal[0], 8) & 0xff);
    // A backslash at the end of a line: the text continues on the next line.
    if (this.#match(/\r\n|\r|\n/y) !== null) return '';
    const char = this.#next();
    return ESCAPES[char] ?? char;
  }

  #word(): PdfValue {
    const ref = this.#match(/(\d{1,10})\s{1,8}(\d{1,5})\s{1,8}R(?![^\0\t\n\f\r ()<>[\]{}/%])/y);
    if (ref !== null) return new PdfRef(Number(ref[1]), Number(ref[2]));
    const number = this.#match(/[+-]?(?:\d{1,20}(?:\.\d{0,20})?|\.\d{1,20})/y);
    if (number !== null) return Number(number[0]);
    const word = this.#match(/true|false|null/y)?.[0];
    if (word === undefined) throw new DamagedPdf();
    return word === 'null' ? null : word === 'true';
  }
}

/** The text of the file, with 1 limit for all that is read from it. */
class PdfText {
  readonly text: string;
  #left = MAX_TOTAL_LENGTH;
  #places: Map<string, number[]> | undefined;

  constructor(text: string) {
    this.text = text;
  }

  /** The value at a position, or undefined when it is damaged or the limit is used. */
  valueAt(at: number): PdfValue | undefined {
    const reader = new ValueReader(
      this.text.slice(at, at + Math.min(MAX_VALUE_LENGTH, this.#left)),
    );
    try {
      return reader.read();
    } catch (error) {
      if (error instanceof DamagedPdf) return undefined;
      throw error;
    } finally {
      this.#left -= reader.used;
    }
  }

  /** The objects of the number that can be read, from the last one in the file. */
  *objectsOf(ref: PdfRef): Generator<PdfValue> {
    this.#places ??= this.#allPlaces();
    const places = this.#places.get(`${String(ref.number)} ${String(ref.generation)}`) ?? [];
    for (const at of places.toReversed()) {
      const value = this.valueAt(at);
      if (value !== undefined) yield value;
    }
  }

  /** The value, or the object that it refers to (1 step: a reference to a reference is damaged). */
  resolved(value: PdfValue | undefined): PdfValue | undefined {
    if (!(value instanceof PdfRef)) return value;
    for (const object of this.objectsOf(value)) return object;
    return undefined;
  }

  /** The last places of each object number: 1 pass over the file for all the references. */
  #allPlaces(): Map<string, number[]> {
    const all = new Map<string, number[]>();
    for (const found of this.text.matchAll(/(?<!\d)(\d{1,10})\s{1,8}(\d{1,5})\s{1,8}obj/g)) {
      const key = `${String(Number(found[1]))} ${String(Number(found[2]))}`;
      const places = all.get(key) ?? [];
      places.push(found.index + found[0].length);
      if (places.length > MAX_OBJECTS) places.shift();
      all.set(key, places);
    }
    return all;
  }
}

function isDictionary(value: PdfValue | undefined): value is PdfDictionary {
  return value instanceof Map;
}

function isName(value: PdfValue | undefined, name: string): boolean {
  return value instanceof PdfName && value.name === name;
}

function trailerFrom(pdf: PdfText, at: number, isStream: boolean): PdfDictionary | undefined {
  const value = pdf.valueAt(at);
  if (!isDictionary(value) || !value.has('Root')) return undefined;
  return isStream && !isName(value.get('Type'), 'XRef') ? undefined : value;
}

/** The trailer at the last startxref: a table with a trailer, or a cross-reference stream. */
function trailerOfStartxref(pdf: PdfText): PdfDictionary | undefined {
  const { text } = pdf;
  const start = text.lastIndexOf('startxref');
  if (start < 0) return undefined;
  const offset = /^startxref\s{1,8}(\d{1,10})/.exec(text.slice(start, start + 32))?.[1];
  if (offset === undefined) return undefined;
  const at = Number(offset);
  const head = text.slice(at, at + 64);
  if (/^\s{0,16}xref/.test(head)) {
    const trailer = text.indexOf('trailer', at);
    return trailer < 0 ? undefined : trailerFrom(pdf, trailer + 'trailer'.length, false);
  }
  const object = /^\s{0,16}\d{1,10}\s{1,8}\d{1,5}\s{1,8}obj/.exec(head)?.[0];
  return object === undefined ? undefined : trailerFrom(pdf, at + object.length, true);
}

/** The newest trailer of the file when startxref is wrong. A PDF viewer makes this search too. */
function searchedTrailer(pdf: PdfText): PdfDictionary | undefined {
  const { text } = pdf;
  const newest = (word: string, read: (at: number) => PdfDictionary | undefined) => {
    let at = text.length;
    for (let count = 0; count < MAX_TRAILERS && at > 0; count += 1) {
      at = text.lastIndexOf(word, at - 1);
      if (at < 0) return undefined;
      const trailer = read(at);
      if (trailer !== undefined) return { at, trailer };
    }
    return undefined;
  };
  const table = newest('trailer', (at) => trailerFrom(pdf, at + 'trailer'.length, false));
  const stream = newest('/XRef', (at) => {
    const from = Math.max(0, at - XREF_HEAD_LENGTH);
    const object = text.slice(from, at).lastIndexOf('obj');
    return object < 0 ? undefined : trailerFrom(pdf, from + object + 'obj'.length, true);
  });
  return ((stream?.at ?? -1) > (table?.at ?? -1) ? stream : table)?.trailer;
}

// The 32 bytes that fill a short password (ISO 32000-1, algorithm 2). The empty password is all of it.
const EMPTY_PASSWORD = Buffer.from(
  '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
  'hex',
);

function md5(...parts: readonly Uint8Array[]): Buffer {
  return createHash('md5').update(Buffer.concat(parts)).digest();
}

/** RC4: OpenSSL 3 does not have it. */
function rc4(key: Uint8Array, data: Uint8Array): Buffer {
  const state = Uint8Array.from({ length: 256 }, (_, i) => i);
  const at = (i: number): number => state[i & 255] ?? 0;
  const swap = (i: number, j: number): void => {
    [state[i], state[j]] = [at(j), at(i)];
  };
  for (let i = 0, j = 0; i < 256; i += 1) {
    j = (j + at(i) + (key[i % key.length] ?? 0)) & 255;
    swap(i, j);
  }
  const out = Buffer.from(data);
  for (let n = 0, i = 0, j = 0; n < out.length; n += 1) {
    i = (i + 1) & 255;
    j = (j + at(i)) & 255;
    swap(i, j);
    out[n] = (out[n] ?? 0) ^ at(at(i) + at(j));
  }
  return out;
}

interface Encryption {
  revision: number;
  owner: Buffer;
  user: Buffer;
  permissions: number;
  id: Buffer;
  encryptMetadata: boolean;
  /** The possible lengths of the key in bytes. */
  keyLengths: readonly number[];
}

/** Revisions 2 to 4 (algorithms 2, 4, 5 and 6 of ISO 32000-1). */
function opensWithMd5(encryption: Encryption): boolean {
  const { revision, owner, user, permissions, id, encryptMetadata } = encryption;
  const flags = Buffer.alloc(4);
  flags.writeInt32LE(permissions);
  const noMetadata = Buffer.alloc(revision >= 4 && !encryptMetadata ? 4 : 0, 0xff);
  const first = md5(EMPTY_PASSWORD, owner.subarray(0, 32), flags, id, noMetadata);
  if (revision === 2) {
    return rc4(first.subarray(0, 5), EMPTY_PASSWORD).equals(user.subarray(0, 32));
  }
  return encryption.keyLengths.some((length) => {
    let key = first.subarray(0, length);
    for (let i = 0; i < 50; i += 1) key = md5(key).subarray(0, length);
    let check = md5(EMPTY_PASSWORD, id);
    for (let i = 0; i < 20; i += 1) {
      check = rc4(
        key.map((byte) => byte ^ i),
        check,
      );
    }
    // Only the first 16 bytes of /U have a meaning.
    return check.equals(user.subarray(0, 16));
  });
}

/** The hash of revision 6 for the empty password (algorithm 2.B of ISO 32000-2). */
function hashOfRevision6(salt: Uint8Array): Buffer {
  let key = createHash('sha256').update(salt).digest();
  // The last byte is at most 255, so the end comes at round 287 at the latest.
  for (let round = 0; ; round += 1) {
    const block = Buffer.concat(Array.from({ length: 64 }, () => key));
    const cipher = createCipheriv('aes-128-cbc', key.subarray(0, 16), key.subarray(16, 32));
    const data = cipher.setAutoPadding(false).update(block);
    // The first 16 bytes as a number modulo 3: 256 modulo 3 is 1, so the sum of the bytes is enough.
    const sum = data.subarray(0, 16).reduce((total, byte) => total + byte, 0);
    const name = (['sha256', 'sha384', 'sha512'] as const)[sum % 3] ?? 'sha256';
    key = createHash(name).update(data).digest();
    if (round >= 63 && (data.at(-1) ?? 0) <= round - 31) return key.subarray(0, 32);
  }
}

/** Revisions 5 and 6: /U has 32 bytes of the hash, then 8 bytes of the salt for this check. */
function opensWithSha({ revision, user }: Encryption): boolean {
  const salt = user.subarray(32, 40);
  const hash = revision === 5 ? createHash('sha256').update(salt).digest() : hashOfRevision6(salt);
  return hash.equals(user.subarray(0, 32));
}

/** A key length in bytes. The number is in bits; some writers give bytes. */
function keyBytes(value: PdfValue | undefined): number | undefined {
  if (typeof value !== 'number') return undefined;
  const bytes = value >= 40 ? value / 8 : value;
  return Number.isInteger(bytes) && bytes >= 5 && bytes <= 16 ? bytes : undefined;
}

/** The parts of the encryption dictionary, or undefined when it is damaged or unknown. */
function encryptionOf(
  pdf: PdfText,
  dictionary: PdfValue,
  trailer: PdfDictionary,
): Encryption | undefined {
  if (!isDictionary(dictionary)) return undefined;
  const value = (key: string): PdfValue | undefined => pdf.resolved(dictionary.get(key));
  const [version, revision, permissions] = [value('V'), value('R'), value('P')];
  const [owner, user] = [value('O'), value('U')];
  if (!isName(value('Filter'), 'Standard')) return undefined;
  if (typeof version !== 'number' || ![1, 2, 4, 5].includes(version)) return undefined;
  if (typeof revision !== 'number' || ![2, 3, 4, 5, 6].includes(revision)) return undefined;
  if (typeof permissions !== 'number') return undefined;
  if (typeof owner !== 'string' || typeof user !== 'string') return undefined;
  // /O and /U have 32 bytes up to revision 4, and 48 bytes from revision 5.
  const length = revision >= 5 ? 48 : 32;
  if (owner.length < length || user.length < length) return undefined;

  const filters = value('CF');
  const filter = isDictionary(filters) ? pdf.resolved(filters.get('StdCF')) : undefined;
  // The declared lengths are not always correct. A wrong length cannot open the PDF by chance, so the 2
  // usual lengths are also tested.
  const keyLengths = [
    keyBytes(value('Length')),
    keyBytes(isDictionary(filter) ? filter.get('Length') : undefined),
    16,
    5,
  ].filter((bytes) => bytes !== undefined);

  const ids = pdf.resolved(trailer.get('ID'));
  const id = Array.isArray(ids) ? pdf.resolved(ids[0]) : undefined;
  return {
    revision,
    owner: Buffer.from(owner, 'latin1'),
    user: Buffer.from(user, 'latin1'),
    // 32 bits with a sign; some writers give them as a positive number.
    permissions: permissions | 0,
    id: Buffer.from(typeof id === 'string' ? id : '', 'latin1'),
    encryptMetadata: value('EncryptMetadata') !== false,
    keyLengths: [...new Set(keyLengths)],
  };
}

function opens(encryption: Encryption): boolean {
  return encryption.revision >= 5 ? opensWithSha(encryption) : opensWithMd5(encryption);
}

/**
 * true: the PDF does not open without a password, or nobody can say that it opens (a damaged or
 * unknown encryption dictionary). false: it opens, also when it limits print or copy.
 */
export function needsPassword(bytes: Uint8Array): boolean {
  const pdf = new PdfText(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1'),
  );
  const trailer = trailerOfStartxref(pdf) ?? searchedTrailer(pdf);
  // No trailer can be read: the entry as text decides, in the last trailer when the file has one.
  if (trailer === undefined) {
    return isEncryptedPdf(bytes.subarray(Math.max(0, pdf.text.lastIndexOf('trailer'))));
  }
  const entry = trailer.get('Encrypt') ?? null;
  // A later text can look like the object of the dictionary: each object of the number counts.
  let isFirst = true;
  for (const dictionary of entry instanceof PdfRef ? pdf.objectsOf(entry) : [entry]) {
    // A null object is the same as no entry.
    if (isFirst && dictionary === null) return false;
    isFirst = false;
    const encryption = encryptionOf(pdf, dictionary, trailer);
    if (encryption !== undefined && opens(encryption)) return false;
  }
  return true;
}
