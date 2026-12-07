// R1-42, owner answer to PR #26 (2026-12-07) on open point O2: a prb.* setting is set only for
// the transaction. A value with is_local false stays on the connection, and with transaction
// pooling a later client can use it as its audit context. Thus no source file calls set_config on a
// prb.* setting with an is_local value other than the literal `true`.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.next']);
const THIS_FILE = 'packages/repo-tests/src/audit-context.test.ts';

function filesUnder(dir: string, extensions: string[]): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return SKIPPED_DIRS.has(entry.name) ? [] : filesUnder(path, extensions);
    return extensions.some((ext) => entry.name.endsWith(ext)) ? [path] : [];
  });
}

function childDirs(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(repoRoot, dir, entry.name));
}

// The source files: packages/*/src, apps/*/src and the migration files.
function sourceFiles(): string[] {
  const code = [...childDirs('packages'), ...childDirs('apps')].flatMap((dir) =>
    filesUnder(join(dir, 'src'), ['.ts', '.tsx', '.mts', '.js', '.mjs']),
  );
  const sql = filesUnder(join(repoRoot, 'packages/db/migrations'), ['.sql']);
  return [...code, ...sql].filter((file) => relative(repoRoot, file) !== THIS_FILE);
}

// The text without full-line comments (`//` in code, `--` in SQL).
function withoutComments(text: string, isSql: boolean): string {
  const mark = isSql ? '--' : '//';
  return text
    .split('\n')
    .map((line) => (line.trimStart().startsWith(mark) ? '' : line))
    .join('\n');
}

// The top-level arguments of the call that opens at `open` (the index of its `(`).
function callArguments(text: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote = '';
  let start = open + 1;
  for (let i = open; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (quote !== '') {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(' || ch === '{' || ch === '[') depth += 1;
    else if (ch === ')' || ch === '}' || ch === ']') {
      depth -= 1;
      if (depth === 0) {
        args.push(text.slice(start, i).trim());
        return args;
      }
    } else if (ch === ',' && depth === 1) {
      args.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  return args;
}

interface Call {
  name: string;
  isLocal: string;
}

// Each set_config call whose name is not a literal of another setting: a literal 'prb.…' name,
// or a name that is not a literal (it can be a prb.* setting).
export function prbSetConfigCalls(text: string, isSql: boolean): Call[] {
  const plain = withoutComments(text, isSql);
  const calls: Call[] = [];
  const lower = plain.toLowerCase();
  for (let at = lower.indexOf('set_config('); at >= 0; at = lower.indexOf('set_config(', at + 1)) {
    const args = callArguments(plain, at + 'set_config'.length);
    const name = args[0] ?? '';
    const literal = /^'[^']*'$/.test(name);
    if (literal && !name.toLowerCase().startsWith("'prb.")) continue;
    calls.push({ name, isLocal: (args[2] ?? '').toLowerCase() });
  }
  return calls;
}

describe('the audit context is local to the transaction (R1-42)', () => {
  it('TC-R1-42-72 no source file sets a prb.* setting with is_local other than true', () => {
    const wrong: string[] = [];
    let seen = 0;
    for (const file of sourceFiles()) {
      const calls = prbSetConfigCalls(readFileSync(file, 'utf8'), file.endsWith('.sql'));
      seen += calls.length;
      for (const call of calls) {
        if (call.isLocal !== 'true') wrong.push(`${relative(repoRoot, file)}: ${call.name}`);
      }
    }
    expect(wrong).toEqual([]);
    // withAudit, the migration runner and releaseClaim set prb.* settings: the scan finds them.
    expect(seen).toBeGreaterThan(10);
  });

  it('TC-R1-42-72 (check) the scan finds a value with is_local false or not a literal', () => {
    const q = "'";
    const name = `${q}prb.reason${q}`;
    const sample = (local: string): string =>
      `select pg_catalog.set_config(${name}, coalesce(x, ${q}a,b${q}), ${local})`;
    expect(prbSetConfigCalls(sample('false'), true)).toEqual([{ name, isLocal: 'false' }]);
    expect(prbSetConfigCalls(sample('v_local'), true)).toEqual([{ name, isLocal: 'v_local' }]);
    expect(prbSetConfigCalls(sample('true'), true)).toEqual([{ name, isLocal: 'true' }]);
    // A name that is not a literal counts; a literal of another setting does not.
    expect(prbSetConfigCalls('set_config($1, $2, false)', true)).toHaveLength(1);
    expect(prbSetConfigCalls(`set_config(${q}TimeZone${q}, ${q}UTC${q}, false)`, true)).toEqual([]);
    // A full-line comment is not a call.
    expect(prbSetConfigCalls(`-- set_config(${name}, ${q}x${q}, false)`, true)).toEqual([]);
  });
});
