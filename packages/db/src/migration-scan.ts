// Finds a migration file that controls the transaction (owner decision 4: each run is one
// transaction). The scan ignores comments, string literals, quoted names and dollar-quoted bodies,
// so `do $$ begin ... end $$;` and a word inside a string are accepted.

const FORBIDDEN_FIRST_WORDS = new Set([
  'begin',
  'start',
  'commit',
  'end',
  'rollback',
  'abort',
  'savepoint',
  'release',
]);

const DOLLAR_TAG = /^\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/;

// The SQL text with each comment, literal and quoted name replaced by one space.
export function stripSqlText(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    const next = text.charAt(i + 1);
    if (c === '-' && next === '-') {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
      out += ' ';
    } else if (c === '/' && next === '*') {
      // PostgreSQL block comments nest.
      let depth = 1;
      i += 2;
      while (i < text.length && depth > 0) {
        if (text.startsWith('/*', i)) {
          depth += 1;
          i += 2;
        } else if (text.startsWith('*/', i)) {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      out += ' ';
    } else if (c === "'" || c === '"') {
      const escapes =
        c === "'" && /[eE]/.test(text.charAt(i - 1)) && !/\w/.test(text.charAt(i - 2));
      i += 1;
      while (i < text.length) {
        if (escapes && text.charAt(i) === '\\') {
          i += 2;
        } else if (text.charAt(i) === c) {
          if (text.charAt(i + 1) === c) i += 2;
          else break;
        } else {
          i += 1;
        }
      }
      i += 1;
      out += ' ';
    } else if (c === '$' && !/[\w$]/.test(text.charAt(i - 1))) {
      const tag = DOLLAR_TAG.exec(text.slice(i))?.[0];
      if (tag === undefined) {
        out += c;
        i += 1;
      } else {
        const end = text.indexOf(tag, i + tag.length);
        i = end === -1 ? text.length : end + tag.length;
        out += ' ';
      }
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

// True when a top-level statement starts a transaction, ends it or uses a savepoint, or when the
// word `concurrently` is in the code (CREATE INDEX CONCURRENTLY cannot run in a transaction).
export function controlsTransaction(text: string): boolean {
  const code = stripSqlText(text).toLowerCase();
  if (/\bconcurrently\b/.test(code)) return true;
  return code.split(';').some((statement) => {
    const first = /^\s*([a-z_]+)/.exec(statement)?.[1];
    return first !== undefined && FORBIDDEN_FIRST_WORDS.has(first);
  });
}
