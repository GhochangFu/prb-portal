// The world of the declaration tests (R1-60, Task 3): the files world of R1-15 with the helpers
// of the route PUT .../application/declarations/:declarationId. After each test the world checks
// each log line and each span of the test (TC-R1-60-53): a line application_declaration_saved has
// exactly the keys of the test case and the base keys; no line and no span has a value of the
// body or of the candidate. It also gives each app of the test its default texts again.
import { DECLARATION_TEXTS, type DeclarationTexts } from '@prb/application';
import type request from 'supertest';
import { afterEach, beforeEach, expect } from 'vitest';
import type { DeclarationTextsHolder } from '../src/application/declaration-texts.provider.js';
import { DECLARATION_TEXT_VERSIONS } from '../src/application/tokens.js';
import type { ApiApp } from './account-world.js';
import { APP, call, type CallOptions } from './draft-world.js';
import { expectNoFileSecret, logTexts, useFilesWorld } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';

export * from './files-world.js';
export { APP, bodyOf, call, fullDraft } from './draft-world.js';
export type { Cand } from './draft-world.js';

// The route of a declaration of the draft of a drive.
export function DECLARATION(code: string, id: string): string {
  return `${APP(code)}/declarations/${encodeURIComponent(id)}`;
}

// The body of a declaration (DECL of the test-case file).
export interface DeclarationBodyOf {
  version: number;
  textVersion: number;
  lang: 'en' | 'bn';
  ticked: boolean;
}

// DECL(P, d, id, body): PUT DECLARATION(code, id) with the session cookie and the body.
export function DECL(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  id: string,
  body: unknown,
  options: Omit<CallOptions, 'cookie' | 'body'> = {},
): Promise<request.Response> {
  return call(c, 'put', DECLARATION(code, id), {
    ...options,
    ...(cookie === undefined ? {} : { cookie }),
    ...(body === undefined ? {} : { body }),
  });
}

// A tick of the photo declaration in a language with the draft version (text version 1).
export function tick(
  version: number,
  lang: 'en' | 'bn' = 'bn',
  textVersion = 1,
): DeclarationBodyOf {
  return { version, textVersion, lang, ticked: true };
}

// An untick with the draft version (text version 1).
export function untick(version: number, lang: 'en' | 'bn' = 'en'): DeclarationBodyOf {
  return { version, textVersion: 1, lang, ticked: false };
}

// The stored photo declaration of a tick in Bengali at T1.
export const STORED_PHOTO = {
  textKey: 'upload.declaration.photo',
  textVersion: 1,
  lang: 'bn',
  tickedAt: '2024-03-10T06:30:00.000Z',
};

// The apps whose texts a test changed.
const changed = new Set<ApiApp>();

function holderOf(c: ApiApp): DeclarationTextsHolder {
  return c.app.get<DeclarationTextsHolder>(DECLARATION_TEXT_VERSIONS, { strict: false });
}

// Gives the app other current texts of the declarations (TC-R1-60-47 (g), TC-R1-60-55).
export function setTextVersions(c: ApiApp, texts: DeclarationTexts): void {
  changed.add(c);
  holderOf(c).use(texts);
}

// The current texts with the photo text at a version.
export function photoAt(textVersion: number): DeclarationTexts {
  return { ...DECLARATION_TEXTS, photo: { ...DECLARATION_TEXTS.photo, textVersion } };
}

// The base keys of a log line (pino and the trace of the telemetry).
export const LOG_KEYS = ['group', 'level', 'msg', 'time'];
export const TRACE_KEYS = ['span_id', 'trace_flags', 'trace_id'];
export const SAVED_KEYS = ['accountId', 'declaration', 'driveCode', 'event', 'requestId', 'result'];

// The texts of the test that no log line and no span may have (TC-R1-60-53): the values that the
// test gives (the account names, the dates of birth, the mobile numbers).
const secrets = new Set<string>();

export function neverLogged(...values: string[]): void {
  for (const value of values) secrets.add(value);
}

// TC-R1-60-53: the lines application_declaration_saved have exactly their keys; no line and no
// span has a value of a body or of the candidate.
export function expectCleanLogs(): void {
  const { lines, spans } = logTexts();
  for (const text of lines) {
    const line = JSON.parse(text) as Record<string, unknown>;
    if (line.event !== 'application_declaration_saved') continue;
    const keys = Object.keys(line);
    for (const key of LOG_KEYS) expect(keys).toContain(key);
    expect(
      keys.filter((key) => !LOG_KEYS.includes(key) && !TRACE_KEYS.includes(key)).sort(),
    ).toEqual(SAVED_KEYS);
    expect(['changed', 'unchanged']).toContain(line.result);
  }
  const texts = [
    ...lines.map((text, i): [string, string] => [`log line ${String(i)}`, text]),
    ...spans.map((text, i): [string, string] => [`span ${String(i)}`, text]),
  ];
  // No storage key, print key, signed link or file content (lead review, TC-R1-15-17 patterns).
  expectNoFileSecret(lines, spans);
  const fixed = ['ANANYA', '1995-06-15', '"ticked"', 'textVersion', 'tickedAt', 'X-Amz-'];
  for (const [where, text] of texts) {
    for (const value of [...fixed, ...secrets]) {
      expect(text.includes(value), `${where} has ${value}`).toBe(false);
    }
  }
}

// Registers the hooks of the test file (see useFilesWorld).
export function useDeclarationWorld(): () => ProfileWorld {
  const world = useFilesWorld();

  beforeEach(() => {
    secrets.clear();
    changed.clear();
  });

  afterEach(() => {
    expectCleanLogs();
    for (const c of changed) holderOf(c).use(DECLARATION_TEXTS);
    changed.clear();
  });

  return world;
}
