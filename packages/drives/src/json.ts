import { DRIVE_LIMITS } from './limits.js';

/** JSON data. Each object of a parse result has no prototype. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type JsonParseResult =
  /** `duplicates`: the path of each repeated key (1 entry for each repeat). */
  | { ok: true; value: Json; duplicates: string[] }
  | { ok: false; code: 'invalid_json'; line: number; column: number }
  | { ok: false; code: 'too_deep' };

/** The mark of a failed parse step. The parser keeps the position of the failure. */
const FAIL: unique symbol = Symbol('json.fail');
type Step = Json | typeof FAIL;

const SPACE = 0x20;
const TAB = 0x09;
const LF = 0x0a;
const CR = 0x0d;
const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const ZERO = 0x30;
const NINE = 0x39;

const ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

function isDigit(code: number): boolean {
  return code >= ZERO && code <= NINE;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** A strict JSON parser (RFC 8259) with a depth limit, duplicate keys and error positions. */
class Parser {
  private pos = 0;
  private failedAt = 0;
  private deep = false;
  readonly duplicates: string[] = [];
  /** The keys and indexes from the root to the value that is parsed now. */
  private readonly segments: (string | number)[] = [];

  constructor(private readonly text: string) {}

  run(): JsonParseResult {
    const value = this.value(0);
    if (value !== FAIL) {
      this.skipSpace();
      if (this.pos < this.text.length) {
        this.fail();
      } else {
        return { ok: true, value, duplicates: this.duplicates };
      }
    }
    if (this.deep) {
      return { ok: false, code: 'too_deep' };
    }
    return { ok: false, code: 'invalid_json', ...this.lineAndColumn(this.failedAt) };
  }

  private fail(at: number = this.pos): typeof FAIL {
    this.failedAt = at;
    return FAIL;
  }

  private code(): number {
    return this.text.charCodeAt(this.pos);
  }

  private skipSpace(): void {
    for (let code = this.code(); ; code = this.code()) {
      if (code !== SPACE && code !== TAB && code !== LF && code !== CR) {
        return;
      }
      this.pos += 1;
    }
  }

  private value(depth: number): Step {
    this.skipSpace();
    const char = this.text.charAt(this.pos);
    switch (char) {
      case '{':
        return this.object(depth + 1);
      case '[':
        return this.list(depth + 1);
      case '"':
        return this.string();
      case 't':
        return this.literal('true', true);
      case 'f':
        return this.literal('false', false);
      case 'n':
        return this.literal('null', null);
      default:
        return char === '-' || isDigit(this.code()) ? this.number() : this.fail();
    }
  }

  private literal(word: string, value: boolean | null): Step {
    if (!this.text.startsWith(word, this.pos)) {
      return this.fail();
    }
    this.pos += word.length;
    return value;
  }

  private number(): Step {
    const start = this.pos;
    if (this.text.charAt(this.pos) === '-') {
      this.pos += 1;
    }
    if (this.code() === ZERO) {
      this.pos += 1;
    } else if (!this.digits()) {
      return this.fail();
    }
    if (this.text.charAt(this.pos) === '.') {
      this.pos += 1;
      if (!this.digits()) {
        return this.fail();
      }
    }
    const exponent = this.text.charAt(this.pos);
    if (exponent === 'e' || exponent === 'E') {
      this.pos += 1;
      const sign = this.text.charAt(this.pos);
      if (sign === '+' || sign === '-') {
        this.pos += 1;
      }
      if (!this.digits()) {
        return this.fail();
      }
    }
    const value = Number(this.text.slice(start, this.pos));
    // A number that is not finite (for example 1e400) has no canonical text. An integer outside
    // the safe range (for example 9007199254740993) cannot be held exactly: the canonical text and
    // the content hash would show another value than the file.
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
      return this.fail(start);
    }
    return value;
  }

  /** Reads 1 or more digits. False when there is no digit. */
  private digits(): boolean {
    const start = this.pos;
    while (isDigit(this.code())) {
      this.pos += 1;
    }
    return this.pos > start;
  }

  /** The value of 4 hexadecimal digits at `at`, or -1. */
  private hex4(at: number): number {
    const digits = this.text.slice(at, at + 4);
    return /^[0-9A-Fa-f]{4}$/.test(digits) ? Number.parseInt(digits, 16) : -1;
  }

  private string(): string | typeof FAIL {
    this.pos += 1;
    const parts: string[] = [];
    let start = this.pos;
    for (;;) {
      const code = this.code();
      if (Number.isNaN(code) || code < SPACE) {
        // The end of the text, or a control character that is not escaped.
        return this.fail();
      }
      if (code === QUOTE) {
        parts.push(this.text.slice(start, this.pos));
        this.pos += 1;
        return parts.join('');
      }
      if (code === BACKSLASH) {
        parts.push(this.text.slice(start, this.pos));
        const escaped = this.escape();
        if (escaped === FAIL) {
          return FAIL;
        }
        parts.push(escaped);
        start = this.pos;
      } else if (isHighSurrogate(code) && isLowSurrogate(this.text.charCodeAt(this.pos + 1))) {
        this.pos += 2;
      } else if (isHighSurrogate(code) || isLowSurrogate(code)) {
        return this.fail();
      } else {
        this.pos += 1;
      }
    }
  }

  /** Reads 1 escape at the backslash. A lone surrogate is not valid. */
  private escape(): string | typeof FAIL {
    const at = this.pos;
    const letter = this.text.charAt(at + 1);
    const simple = Object.hasOwn(ESCAPES, letter) ? ESCAPES[letter] : undefined;
    if (simple !== undefined) {
      this.pos += 2;
      return simple;
    }
    if (letter !== 'u') {
      return this.fail(at);
    }
    const unit = this.hex4(at + 2);
    if (unit < 0 || isLowSurrogate(unit)) {
      return this.fail(at);
    }
    if (!isHighSurrogate(unit)) {
      this.pos += 6;
      return String.fromCharCode(unit);
    }
    const low = this.text.startsWith('\\u', at + 6) ? this.hex4(at + 8) : -1;
    if (!isLowSurrogate(low)) {
      return this.fail(at);
    }
    this.pos += 12;
    return String.fromCharCode(unit, low);
  }

  private tooDeep(depth: number): boolean {
    if (depth > DRIVE_LIMITS.jsonDepth) {
      this.deep = true;
      return true;
    }
    return false;
  }

  private list(depth: number): Step {
    if (this.tooDeep(depth)) {
      return FAIL;
    }
    this.pos += 1;
    const result: Json[] = [];
    this.skipSpace();
    if (this.text.charAt(this.pos) === ']') {
      this.pos += 1;
      return result;
    }
    for (;;) {
      this.segments.push(result.length);
      const value = this.value(depth);
      this.segments.pop();
      if (value === FAIL) {
        return FAIL;
      }
      result.push(value);
      this.skipSpace();
      const char = this.text.charAt(this.pos);
      this.pos += 1;
      if (char === ']') {
        return result;
      }
      if (char !== ',') {
        return this.fail(this.pos - 1);
      }
    }
  }

  private object(depth: number): Step {
    if (this.tooDeep(depth)) {
      return FAIL;
    }
    this.pos += 1;
    const result = Object.create(null) as { [key: string]: Json };
    this.skipSpace();
    if (this.text.charAt(this.pos) === '}') {
      this.pos += 1;
      return result;
    }
    for (;;) {
      this.skipSpace();
      if (this.code() !== QUOTE) {
        return this.fail();
      }
      const key = this.string();
      if (key === FAIL) {
        return FAIL;
      }
      this.skipSpace();
      if (this.text.charAt(this.pos) !== ':') {
        return this.fail();
      }
      this.pos += 1;
      this.segments.push(key);
      if (Object.hasOwn(result, key)) {
        this.duplicates.push(this.path());
      }
      const value = this.value(depth);
      this.segments.pop();
      if (value === FAIL) {
        return FAIL;
      }
      result[key] = value;
      this.skipSpace();
      const char = this.text.charAt(this.pos);
      this.pos += 1;
      if (char === '}') {
        return result;
      }
      if (char !== ',') {
        return this.fail(this.pos - 1);
      }
    }
  }

  /** The path of the value that is parsed now. It stops above a key longer than 64 units. */
  private path(): string {
    let path = '';
    for (const segment of this.segments) {
      if (typeof segment === 'number') {
        path = `${path}[${String(segment)}]`;
      } else if (segment.length > DRIVE_LIMITS.echoLength) {
        return path;
      } else {
        path = path === '' ? segment : `${path}.${segment}`;
      }
    }
    return path;
  }

  /** Line and column (from 1; the column counts UTF-16 units) of a position. */
  private lineAndColumn(at: number): { line: number; column: number } {
    let line = 1;
    let column = 1;
    for (let index = 0; index < at; index += 1) {
      const code = this.text.charCodeAt(index);
      if (code === LF || (code === CR && this.text.charCodeAt(index + 1) !== LF)) {
        line += 1;
        column = 1;
      } else if (code !== CR) {
        column += 1;
      }
    }
    return { line, column };
  }
}

/**
 * Parses a JSON text strictly: no comment, no trailing comma, no white space other than space,
 * tab, LF and CR, no number that is not finite, no lone surrogate, a nesting of 64 or less. A key
 * that is repeated is in `duplicates`. Never throws.
 */
export function parseJson(text: string): JsonParseResult {
  return new Parser(text).run();
}
