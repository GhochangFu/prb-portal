// R1-40: a static check of the source (lead scope "Also a static check of the source"; legacy
// problem 7). Only the shared logger factory calls pino; no console call; no span attribute key
// that names a secret; no option of an instrumentation that copies query values or headers to a
// span. The flow test file of the real flows has its test case IDs.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const LOGGER_FILE = 'packages/http/src/logger.ts';
const SKIPPED_PACKAGES = ['repo-tests', 'testing', 'ui'];
const SECRET_WORDS = [
  'password',
  'otp',
  'secret',
  'token',
  'aadhaar',
  'recovery',
  'cookie',
  'authorization',
];

// The .ts files of a src folder, without test files (*.test.ts, a folder test).
function sourceFiles(dir: string): string[] {
  const root = join(repoRoot, dir);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .filter((name) => !name.split(sep).includes('test'))
    .map((name) => join(root, name));
}

function checkedFiles(): string[] {
  const packages = readdirSync(join(repoRoot, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !SKIPPED_PACKAGES.includes(entry.name))
    .map((entry) => `packages/${entry.name}/src`)
    .filter((dir) => {
      try {
        readdirSync(join(repoRoot, dir));
        return true;
      } catch {
        return false;
      }
    });
  const apps = ['apps/api/src', 'apps/otp/src', 'apps/worker/src', 'apps/recorder/src'];
  return [...apps, ...packages].flatMap(sourceFiles);
}

// The code of a file without its comments, as 1 text.
function codeOf(source: string): string {
  return codeLinesOf(source)
    .map((line) => line.text)
    .join('\n');
}

// (a) A call of pino.
function callsPino(code: string): boolean {
  return /(?<![A-Za-z0-9_$.])pino\(/.test(code);
}

// (b) A console call.
function callsConsole(code: string): boolean {
  return /\bconsole\.(?:log|info|warn|error|debug)\(/.test(code);
}

// The keys of the object text after an opening brace, up to the matching closing brace.
function objectKeys(code: string, open: number): string[] {
  let depth = 0;
  let end = open;
  for (; end < code.length; end += 1) {
    const char = code[end];
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const body = code.slice(open + 1, end);
  const keys: string[] = [];
  for (const match of body.matchAll(
    /(?:^|[,{\s])(?:(['"`])([^'"`\n]+)\1|([A-Za-z_$][\w$.]*))\s*:/g,
  )) {
    keys.push(match[2] ?? match[3] ?? '');
  }
  // A shorthand property: a name between a comma or the start and a comma or the end.
  for (const match of body.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*(?=,|$)/g)) {
    keys.push(match[1] ?? '');
  }
  return keys;
}

// The attribute keys of the code: the first argument of setAttribute, the keys of the object of
// setAttributes and of an attributes object.
function attributeKeys(code: string): string[] {
  const keys: string[] = [];
  for (const match of code.matchAll(/\.setAttribute\(\s*(['"`])([^'"`]+)\1/g)) {
    keys.push(match[2] ?? '');
  }
  // Also a key set on an attributes object (`attributes['http.route'] = route`).
  for (const match of code.matchAll(/\battributes\[\s*(['"`])([^'"`]+)\1\s*\]\s*=(?!=)/g)) {
    keys.push(match[2] ?? '');
  }
  // Also an object of attributes in a typed variable (`const attributes: Attributes = {`).
  const objects = [
    /\.setAttributes\(\s*\{/g,
    /\battributes\s*:\s*\{/g,
    /\battributes\s*:\s*[A-Za-z_$][\w$<>, ]*=\s*\{/g,
  ];
  for (const pattern of objects) {
    for (const match of code.matchAll(pattern)) {
      keys.push(...objectKeys(code, match.index + match[0].length - 1));
    }
  }
  return keys;
}

// (c) The attribute keys of the code that contain a secret word (any case).
function secretAttributeKeys(code: string): string[] {
  return attributeKeys(code).filter((key) =>
    SECRET_WORDS.some((word) => key.toLowerCase().includes(word)),
  );
}

// (d) An instrumentation option that copies the query values to a span.
function reportsValues(code: string): boolean {
  return /enhancedDatabaseReporting\s*:\s*true/.test(code);
}

// (e) An instrumentation option that copies headers to a span.
function copiesHeaders(code: string): boolean {
  return code.includes('headersToSpanAttributes');
}

describe('the telemetry source', () => {
  it('TC-R1-40-65 the source has 1 pino call, no console call and no secret attribute key', () => {
    const files = checkedFiles();
    const names = files.map((file) => relative(repoRoot, file).split(sep).join('/'));
    expect(names).toContain(LOGGER_FILE);
    expect(names).toContain('packages/telemetry/src/bullmq.ts');
    expect(names).toContain('apps/recorder/src/main.ts');
    expect(names.some((name) => name.startsWith('packages/testing/'))).toBe(false);
    expect(names.some((name) => name.endsWith('.test.ts'))).toBe(false);
    const problems: string[] = [];
    const seen: string[] = [];
    files.forEach((file, index) => {
      const name = names[index] ?? file;
      const code = codeOf(readFileSync(file, 'utf8'));
      seen.push(...attributeKeys(code));
      if (callsPino(code) && name !== LOGGER_FILE) problems.push(`${name}: pino(`);
      if (callsConsole(code)) problems.push(`${name}: console call`);
      for (const key of secretAttributeKeys(code)) problems.push(`${name}: attribute key ${key}`);
      if (reportsValues(code)) problems.push(`${name}: enhancedDatabaseReporting`);
      if (copiesHeaders(code)) problems.push(`${name}: headersToSpanAttributes`);
    });
    expect(problems).toEqual([]);
    // The search reads the attribute keys of the product (not an empty search).
    expect(seen).toContain('http.route');
    expect(seen).toContain('db.system.name');
    // The shared factory calls pino.
    expect(callsPino(codeOf(readFileSync(join(repoRoot, LOGGER_FILE), 'utf8')))).toBe(true);
  });

  it('TC-R1-40-65 (checks) the patterns find each kind of problem', () => {
    expect(callsPino('const logger = pino({ level });')).toBe(true);
    expect(callsPino('const http = pinoHttp({ logger });')).toBe(false);
    expect(callsConsole("console.log('x');")).toBe(true);
    for (const method of ['info', 'warn', 'error', 'debug']) {
      expect(callsConsole(`console.${method}(value);`), method).toBe(true);
    }
    expect(callsConsole('logger.info(value);')).toBe(false);
    expect(secretAttributeKeys("span.setAttribute('prb.otp.code', code);")).toEqual([
      'prb.otp.code',
    ]);
    expect(
      secretAttributeKeys("span.setAttributes({ 'http.route': r, userPassword: p });"),
    ).toEqual(['userPassword']);
    expect(
      secretAttributeKeys("tracer.startSpan('x', {\n  attributes: { 'session.Token': t },\n});"),
    ).toEqual(['session.Token']);
    expect(secretAttributeKeys('span.setAttributes({ cookie });')).toEqual(['cookie']);
    expect(secretAttributeKeys("attributes['prb.recovery'] = r;")).toEqual(['prb.recovery']);
    expect(secretAttributeKeys("const attributes: Attributes = { 'prb.secret': s };")).toEqual([
      'prb.secret',
    ]);
    expect(secretAttributeKeys("span.setAttribute('http.route', route);")).toEqual([]);
    expect(reportsValues('new PgInstrumentation({ enhancedDatabaseReporting: true })')).toBe(true);
    expect(reportsValues('new PgInstrumentation({ enhancedDatabaseReporting: false })')).toBe(
      false,
    );
    expect(copiesHeaders('{ headersToSpanAttributes: { server: { requestHeaders: [] } } }')).toBe(
      true,
    );
    // A comment is no code.
    expect(callsConsole(codeOf("// console.log('x');\nconst a = 1;"))).toBe(false);
  });

  it('TC-R1-40-95 the flow test file has the test case IDs', () => {
    const text = readFileSync(
      join(repoRoot, 'apps/api/test/telemetry/no-secret-flows.test.ts'),
      'utf8',
    );
    for (const id of [
      'TC-R1-40-53',
      'TC-R1-40-60',
      'TC-R1-40-61',
      'TC-R1-40-62',
      'TC-R1-40-63',
      'TC-R1-40-64',
    ]) {
      expect(text, id).toContain(id);
    }
    expect(text).not.toContain('.skip');
    expect(text).not.toContain('.todo');
  });
});
