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

// JSON.parse that keeps the source text of each number (reviver argument `context.source`).
export function parseLossless(text: string): JsonValue {
  const value: unknown = JSON.parse(
    text,
    (_key: string, parsed: unknown, context?: { source?: string }): unknown =>
      typeof parsed === 'number' ? new JsonNumber(context?.source ?? '') : parsed,
  );
  return value as JsonValue;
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

function valueText(value: unknown): string {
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
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    return `[${items.map(valueText).join(', ')}]`;
  }
  if (typeof value === 'object' && isPlainObject(value)) {
    const members = Object.entries(value).map(([key, member]) => ({
      text: `${stringText(key)}: ${valueText(member)}`,
      bytes: Buffer.from(key, 'utf8'),
    }));
    members.sort((a, b) => compareKeys(a.bytes, b.bytes));
    return `{${members.map((member) => member.text).join(', ')}}`;
  }
  throw new TypeError('not a JSON value');
}

// The jsonb::text of the value.
export function canonicalJson(value: JsonValue): string {
  return valueText(value);
}
