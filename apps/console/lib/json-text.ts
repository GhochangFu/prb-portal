// A small scanner of JSON texts (R1-28 planner decision D17). The admin group sends the JSON values
// of the audit log as the texts of PostgreSQL (D6): JSON.parse would change a number of more than
// 15 digits, so the console keeps the raw text of each member and each element. Pure: no import.

const WHITE = new Set([' ', '\t', '\n', '\r']);
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;
const LITERALS = ['true', 'false', 'null'] as const;

class BadJson extends Error {}

function skip(text: string, at: number): number {
  let i = at;
  while (i < text.length && WHITE.has(text.charAt(i))) i += 1;
  return i;
}

// The end (after the closing quote) of the string that starts at `at`.
function stringEnd(text: string, at: number): number {
  let i = at + 1;
  while (i < text.length) {
    const char = text.charAt(i);
    if (char === '"') return i + 1;
    if (char === '\\') {
      const next = text.charAt(i + 1);
      if (next === 'u') {
        if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) throw new BadJson();
        i += 6;
      } else if ('"\\/bfnrt'.includes(next) && next !== '') {
        i += 2;
      } else {
        throw new BadJson();
      }
      continue;
    }
    if (char.charCodeAt(0) < 0x20) throw new BadJson();
    i += 1;
  }
  throw new BadJson();
}

// The end of the value that starts at `at` (no white space before it).
function valueEnd(text: string, at: number): number {
  const char = text.charAt(at);
  if (char === '"') return stringEnd(text, at);
  if (char === '{') return membersOf(text, at).end;
  if (char === '[') return elementsOf(text, at).end;
  for (const literal of LITERALS) {
    if (text.startsWith(literal, at)) return at + literal.length;
  }
  const number = NUMBER.exec(text.slice(at));
  if (number === null) throw new BadJson();
  return at + number[0].length;
}

function membersOf(
  text: string,
  at: number,
): { members: { key: string; raw: string }[]; end: number } {
  const members: { key: string; raw: string }[] = [];
  let i = skip(text, at + 1);
  if (text.charAt(i) === '}') return { members, end: i + 1 };
  for (;;) {
    if (text.charAt(i) !== '"') throw new BadJson();
    const keyEnd = stringEnd(text, i);
    const key = JSON.parse(text.slice(i, keyEnd)) as string;
    i = skip(text, keyEnd);
    if (text.charAt(i) !== ':') throw new BadJson();
    const start = skip(text, i + 1);
    const end = valueEnd(text, start);
    members.push({ key, raw: text.slice(start, end) });
    i = skip(text, end);
    const sep = text.charAt(i);
    if (sep === '}') return { members, end: i + 1 };
    if (sep !== ',') throw new BadJson();
    i = skip(text, i + 1);
  }
}

function elementsOf(text: string, at: number): { elements: string[]; end: number } {
  const elements: string[] = [];
  let i = skip(text, at + 1);
  if (text.charAt(i) === ']') return { elements, end: i + 1 };
  for (;;) {
    const end = valueEnd(text, i);
    elements.push(text.slice(i, end));
    i = skip(text, end);
    const sep = text.charAt(i);
    if (sep === ']') return { elements, end: i + 1 };
    if (sep !== ',') throw new BadJson();
    i = skip(text, i + 1);
  }
}

// The whole text is 1 value that starts with `open`: the result of read, or null.
function whole<T>(text: string, open: string, read: (at: number) => T & { end: number }): T | null {
  try {
    const start = skip(text, 0);
    if (text.charAt(start) !== open) return null;
    const result = read(start);
    return skip(text, result.end) === text.length ? result : null;
  } catch (error) {
    if (error instanceof BadJson || error instanceof SyntaxError) return null;
    throw error;
  }
}

/** The members of the top level of a JSON object text, in the order of the text. null: not an object. */
export function objectMembers(text: string): { key: string; raw: string }[] | null {
  return whole(text, '{', (at) => membersOf(text, at))?.members ?? null;
}

/** The raw texts of the elements of a JSON array text. null: not an array. */
export function arrayElements(text: string): string[] | null {
  return whole(text, '[', (at) => elementsOf(text, at))?.elements ?? null;
}

/** The text with no white space outside the strings. */
export function compactJson(raw: string): string {
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const char = raw.charAt(i);
    if (char === '"') {
      let end: number;
      try {
        end = stringEnd(raw, i);
      } catch {
        end = raw.length;
      }
      out += raw.slice(i, end);
      i = end;
      continue;
    }
    if (!WHITE.has(char)) out += char;
    i += 1;
  }
  return out;
}

/** 'null' | 'string' | 'number' | 'boolean' | 'object' | 'array' of a raw JSON value. */
export function jsonKind(raw: string): string {
  const first = raw.charAt(skip(raw, 0));
  if (first === '"') return 'string';
  if (first === '{') return 'object';
  if (first === '[') return 'array';
  if (first === 't' || first === 'f') return 'boolean';
  if (first === 'n') return 'null';
  return 'number';
}
