// The canonical text of a JSON value: the text that PostgreSQL writes for a jsonb value
// (jsonb::text). The hash of an audit row is the SHA-256 of this text (design 14.3).

// The grammar of a JSON number (RFC 8259).
const NUMBER = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/;
// A lone surrogate: a string that UTF-8 (and jsonb) cannot hold.
const LONE_SURROGATE = /[\ud800-\udfff]/u;
// The limits of numeric in PostgreSQL: |exponent| < INT_MAX / 2, 131072 digits before the
// decimal point, 16383 digits after it. jsonb refuses a number outside them.
const MAX_EXPONENT = 1073741823;
const MAX_INTEGER_DIGITS = 131072;
const MAX_SCALE = 16383;

// The text of a JSON number, not changed.
export class JsonNumber {
  readonly source: string;

  constructor(source: string) {
    if (!NUMBER.test(source)) throw new TypeError('not a JSON number');
    this.source = source;
  }
}

// A JSON value. parseLossless gives a JsonNumber for each number; a plain number is written as
// String(n) (refused when that text has an exponent).
export type JsonValue =
  null | boolean | string | number | JsonNumber | JsonValue[] | { [key: string]: JsonValue };

// The grammar of RFC 8259, as JSON.parse reads it. A number at a position of the text.
const NUMBER_AT = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const HEX4 = /^[0-9a-fA-F]{4}$/;
const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ['\\', '\\'],
  ['/', '/'],
  ['b', '\b'],
  ['f', '\f'],
  ['n', '\n'],
  ['r', '\r'],
  ['t', '\t'],
]);

type JsonObject = { [key: string]: JsonValue };
type Frame = { array: JsonValue[] } | { object: JsonObject; key: string };

// An own property, as JSON.parse makes it: also for the key __proto__, and the last of duplicate
// keys wins (in the place of the first).
function setMember(object: JsonObject, key: string, value: JsonValue): void {
  Object.defineProperty(object, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

// Reads a JSON text with an explicit stack (no recursion: a deep value cannot overflow the call
// stack). The results are those of JSON.parse, but each number is a JsonNumber with its source
// text. A text that JSON.parse refuses gives a SyntaxError.
class Reader {
  private readonly text: string;
  private at = 0;

  constructor(text: string) {
    this.text = text;
  }

  fail(): never {
    throw new SyntaxError(`not valid JSON at position ${String(this.at)}`);
  }

  space(): void {
    for (;;) {
      const char = this.text[this.at];
      if (char !== ' ' && char !== '\t' && char !== '\n' && char !== '\r') return;
      this.at += 1;
    }
  }

  // Skips spaces, then returns the next character (undefined at the end).
  peek(): string | undefined {
    this.space();
    return this.text[this.at];
  }

  take(char: string): boolean {
    if (this.peek() !== char) return false;
    this.at += 1;
    return true;
  }

  end(): void {
    if (this.peek() !== undefined) this.fail();
  }

  string(): string {
    if (!this.take('"')) this.fail();
    let out = '';
    let start = this.at;
    for (;;) {
      const char = this.text[this.at];
      if (char === undefined || char < ' ') this.fail();
      if (char === '"') {
        out += this.text.slice(start, this.at);
        this.at += 1;
        return out;
      }
      if (char === '\\') {
        out += this.text.slice(start, this.at);
        const escape = this.text[this.at + 1] ?? '';
        if (escape === 'u') {
          const hex = this.text.slice(this.at + 2, this.at + 6);
          if (!HEX4.test(hex)) this.fail();
          out += String.fromCharCode(parseInt(hex, 16));
          this.at += 6;
        } else {
          const decoded = ESCAPES.get(escape);
          if (decoded === undefined) this.fail();
          out += decoded;
          this.at += 2;
        }
        start = this.at;
      } else {
        this.at += 1;
      }
    }
  }

  // A string, a number, true, false or null.
  scalar(): JsonValue {
    const char = this.peek();
    if (char === '"') return this.string();
    for (const [word, value] of [
      ['true', true],
      ['false', false],
      ['null', null],
    ] as const) {
      if (this.text.startsWith(word, this.at)) {
        this.at += word.length;
        return value;
      }
    }
    NUMBER_AT.lastIndex = this.at;
    const number = NUMBER_AT.exec(this.text);
    if (number === null) this.fail();
    this.at += number[0].length;
    return new JsonNumber(number[0]);
  }

  // The key of a member and its colon.
  key(): string {
    const key = this.string();
    if (!this.take(':')) this.fail();
    return key;
  }

  value(): JsonValue {
    const stack: Frame[] = [];
    for (;;) {
      // Read a value. An array or an object with members opens a frame.
      let value: JsonValue;
      if (this.take('[')) {
        if (this.take(']')) value = [];
        else {
          stack.push({ array: [] });
          continue;
        }
      } else if (this.take('{')) {
        if (this.take('}')) value = {};
        else {
          stack.push({ object: {}, key: this.key() });
          continue;
        }
      } else {
        value = this.scalar();
      }
      // Put the value into its frame; close each frame that ends here.
      for (;;) {
        const frame = stack.at(-1);
        if (frame === undefined) return value;
        if ('array' in frame) {
          frame.array.push(value);
          if (this.take(',')) break;
          if (!this.take(']')) this.fail();
          value = frame.array;
        } else {
          setMember(frame.object, frame.key, value);
          if (this.take(',')) {
            frame.key = this.key();
            break;
          }
          if (!this.take('}')) this.fail();
          value = frame.object;
        }
        stack.pop();
      }
    }
  }
}

// JSON.parse that keeps the source text of each number, without recursion.
export function parseLossless(text: string): JsonValue {
  const reader = new Reader(text);
  const value = reader.value();
  reader.end();
  return value;
}

// The text that numeric_out writes for the number: no exponent, no sign for zero, and the
// scale of numeric_in (the digits after the point, less the exponent; not below 0).
function numberText(source: string): string {
  const parts = NUMBER.exec(source);
  if (parts === null) throw new TypeError('not a JSON number');
  const minus = parts[1] ?? '';
  const integer = parts[2] ?? '';
  const fraction = parts[3] ?? '';
  const exponent = Number(parts[4] ?? '0');
  if (!(Math.abs(exponent) < MAX_EXPONENT)) throw new TypeError('number out of range');
  const scale = Math.max(0, fraction.length - exponent);
  if (scale > MAX_SCALE) throw new TypeError('number out of range');

  const all = integer + fraction;
  const digits = all.replace(/^0+/, '');
  if (digits === '') return scale === 0 ? '0' : `0.${'0'.repeat(scale)}`;
  // The position of the decimal point in `digits`.
  const point = integer.length + exponent - (all.length - digits.length);
  if (point > MAX_INTEGER_DIGITS) throw new TypeError('number out of range');
  const whole = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0');
  const after = point < 0 ? '0'.repeat(-point) + digits : digits.slice(point);
  return scale === 0 ? minus + whole : `${minus}${whole}.${after.padEnd(scale, '0')}`;
}

// A string as escape_json of PostgreSQL writes it: \" \\ \b \f \n \r \t, \u00xx for the other
// characters below U+0020, all other characters as they are.
function stringText(value: string): string {
  if (LONE_SURROGATE.test(value)) throw new TypeError('string with a lone surrogate');
  let out = '"';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    switch (char) {
      case '"':
        out += '\\"';
        break;
      case '\\':
        out += '\\\\';
        break;
      case '\b':
        out += '\\b';
        break;
      case '\f':
        out += '\\f';
        break;
      case '\n':
        out += '\\n';
        break;
      case '\r':
        out += '\\r';
        break;
      case '\t':
        out += '\\t';
        break;
      default:
        out += code < 0x20 ? `\\u${code.toString(16).padStart(4, '0')}` : char;
    }
  }
  return `${out}"`;
}

// The order of the keys of a jsonb object: first the length in UTF-8 bytes, then the bytes.
function compareKeys(a: Buffer, b: Buffer): number {
  return a.length === b.length ? Buffer.compare(a, b) : a.length - b.length;
}

function isPlainObject(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// The text of a value that is not an array or an object.
function scalarText(value: unknown): string {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (typeof value === 'string') return stringText(value);
  if (typeof value === 'number') {
    // A plain number is written as String(n); a text with an exponent is refused.
    const source = String(value);
    if (!Number.isFinite(value) || /[eE]/.test(source)) {
      throw new TypeError('number without a plain decimal text');
    }
    return numberText(source);
  }
  if (value instanceof JsonNumber) return numberText(value.source);
  throw new TypeError('not a JSON value');
}

// A step of the writer: a text to write, a value to write, or the end of an array or an object.
type Step = { text: string } | { value: unknown } | { leave: object };

// Writes with an explicit stack (no recursion: a deep value cannot overflow the call stack). The
// arrays and objects on the path from the root to the value are kept: a value that holds itself
// (a cycle) is refused with a TypeError. A value used 2 times, not on its own path, is written.
function valueText(root: unknown): string {
  const out: string[] = [];
  const steps: Step[] = [{ value: root }];
  const path = new Set<object>();
  for (let step = steps.pop(); step !== undefined; step = steps.pop()) {
    if ('text' in step) {
      out.push(step.text);
      continue;
    }
    if ('leave' in step) {
      path.delete(step.leave);
      continue;
    }
    const { value } = step;
    // The parts of an array or an object, in the order of the text.
    const parts: Step[] = [];
    if (typeof value === 'object' && value !== null && !(value instanceof JsonNumber)) {
      if (path.has(value)) throw new TypeError('cyclic value');
      path.add(value);
    }
    if (Array.isArray(value)) {
      const items: unknown[] = value;
      parts.push({ text: '[' });
      items.forEach((item, i) => {
        if (i > 0) parts.push({ text: ', ' });
        parts.push({ value: item });
      });
      parts.push({ text: ']' }, { leave: value });
    } else if (typeof value === 'object' && value !== null && !(value instanceof JsonNumber)) {
      if (!isPlainObject(value)) throw new TypeError('not a JSON value');
      const members = Object.entries(value as Record<string, unknown>).map(([key, member]) => ({
        key: `${stringText(key)}: `,
        member,
        bytes: Buffer.from(key, 'utf8'),
      }));
      members.sort((a, b) => compareKeys(a.bytes, b.bytes));
      parts.push({ text: '{' });
      members.forEach((entry, i) => {
        if (i > 0) parts.push({ text: ', ' });
        parts.push({ text: entry.key }, { value: entry.member });
      });
      parts.push({ text: '}' }, { leave: value });
    } else {
      out.push(scalarText(value));
    }
    // The stack gives the parts back in the reverse order: { leave } (the last part) comes last.
    for (let i = parts.length - 1; i >= 0; i -= 1) steps.push(parts[i] ?? { text: '' });
  }
  return out.join('');
}

// The jsonb::text of the value.
export function canonicalJson(value: JsonValue): string {
  return valueText(value);
}
