// The parts of the guide script (R1-144) that need no browser: the arguments, the guard of the
// pictures, the drive file, the parts of a tall screen and the check of an old guide.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { readArgs } from '../guide/args';
import { checkGuide } from '../guide/check';
import { missingAnswer, parseDriveFile } from '../guide/drive-file';
import { problemOf, redact } from '../guide/guard';
import { boxInPicture, partsOf, type PlacedField } from '../guide/parts';
import { readGeneralTexts, stepTextOf } from '../guide/texts';
import { adAt, testAd } from './advertisement-fixtures';
import { C1 } from './public-drives-fixtures';

const CODE = '482915';
const ENV = { GUIDE_OTP_CODE: CODE };
const MAKE = ['--drive-file', 'd.json', '--out', '/tmp/guides'];
const EXAMPLE = new URL('../guide/drives/t_guide_2018.json', import.meta.url);

function urlResult(url: string): ReturnType<typeof readArgs> {
  return readArgs(['--base-url', url, ...MAKE], ENV);
}

describe('TC-R1-144-13 the arguments of the script', () => {
  test.each([
    'http://127.0.0.1:3000',
    'http://localhost:3000',
    'https://localhost',
    'https://test.prb.example',
    'https://prb-demo.example',
    'https://portal.test.example',
  ])('TC-R1-144-13 accepts %s', (url) => {
    expect(urlResult(url)).toMatchObject({ ok: true, options: { baseUrl: new URL(url).origin } });
  });

  test.each([
    'https://prb.example',
    'https://latest.prb.example',
    'https://democracy.example',
    'http://test.prb.example',
    'https://prb.example/test',
    'https://test@prb.example',
    'https://user:x@test.prb.example',
    'ftp://localhost',
    'test',
  ])('TC-R1-144-13 refuses %s', (url) => {
    expect(urlResult(url)).toMatchObject({ ok: false });
  });

  test('TC-R1-144-13 the code comes only from the environment, and no message has it', () => {
    const url = ['--base-url', 'http://localhost:1'];
    expect(readArgs([...url, ...MAKE], ENV)).toMatchObject({ ok: true, options: { code: CODE } });
    for (const [argv, env] of [
      [[...url, ...MAKE], {}],
      [[...url, ...MAKE], { GUIDE_OTP_CODE: `${CODE}9` }],
      [[...url, ...MAKE, '--code', CODE], ENV],
      [[...url, ...MAKE, CODE], ENV],
      [[...url, ...MAKE, '--mobile', CODE], ENV],
      [url, ENV],
      [MAKE, ENV],
    ] as const) {
      const result = readArgs(argv, env);
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain(CODE);
    }
  });

  test('TC-R1-144-13 the check needs a drive code and no one-time code', () => {
    const base = ['--check', '--base-url', 'http://localhost:1', '--out', '/tmp/guides'];
    expect(readArgs([...base, '--drive', 't_guide'], {})).toMatchObject({
      ok: true,
      options: { mode: 'check', drive: 't_guide' },
    });
    expect(readArgs(base, {}).ok).toBe(false);
    expect(readArgs([...base, '--drive', '../x'], {}).ok).toBe(false);
  });
});

describe('TC-R1-144-14 the guard of the pictures', () => {
  const secrets = [CODE, 'Kx7-secret-Password'];

  test.each([
    [`Your code is ${CODE}.`, 'secret'],
    [CODE.split('').join('\n'), 'secret'],
    ['the text Kx7-secret-Password here', 'secret'],
    ['234123412346', 'aadhaar'],
    ['2341 2341 2346', 'aadhaar'],
    ['Aadhaar 2341-2341-2346.', 'aadhaar'],
    ['General', 'general'],
    ['Category\nGeneral (UR)', 'general'],
    ['Category: General', 'general'],
    ['General category', 'general'],
  ])('TC-R1-144-14 refuses %j', (text, problem) => {
    expect(problemOf(text, secrets)).toBe(problem);
  });

  test.each([
    'Unreserved (UR)',
    'General instructions for the candidates',
    '+91 98765 43210',
    '+919876543210',
    'WBPRB26R0000001',
    `1${CODE}7`,
    '05-04-2019 23:59',
  ])('TC-R1-144-14 accepts %j', (text) => {
    expect(problemOf(text, secrets)).toBeNull();
  });

  test('TC-R1-144-14 a message has no secret', () => {
    expect(redact(`fill("${CODE}") fill("Kx7-secret-Password")`, secrets)).toBe(
      'fill("***") fill("***")',
    );
  });
});

describe('TC-R1-144-15 the drive file', () => {
  const text = readFileSync(new URL('../guide/drives/t_guide_2018.json', import.meta.url), 'utf8');
  const value = (): Record<string, unknown> => JSON.parse(text) as Record<string, unknown>;

  test('TC-R1-144-15 the example is correct', () => {
    expect(parseDriveFile(value())).toMatchObject({
      ok: true,
      file: { driveCode: 't_guide_2018' },
    });
  });

  test('TC-R1-144-15 an unknown key and a wrong drive code are refused with their place', () => {
    expect(parseDriveFile({ ...value(), answer: {} })).toMatchObject({
      ok: false,
      message: expect.stringContaining('answer') as string,
    });
    expect(parseDriveFile({ ...value(), driveCode: '../x' })).toMatchObject({
      ok: false,
      message: expect.stringContaining('driveCode') as string,
    });
    expect(
      parseDriveFile({ ...value(), profile: { ...(value().profile as object), aadhaar: '1' } }).ok,
    ).toBe(false);
  });

  test('TC-R1-144-15 a missing required answer is named with its label and its options', () => {
    const message = missingAnswer({ id: 'hill_area', label: 'Hill area', options: ['Yes', 'No'] });
    for (const part of ['hill_area', 'Hill area', 'Yes', 'No']) expect(message).toContain(part);
  });
});

function row(id: string, y: number, h = 60, x = 0): PlacedField {
  return { id, desktop: { x, y, w: 200, h }, phone: { x: 0, y: y * 2, w: 300, h } };
}

test('TC-R1-144-14 the code is found after other digits, and not as a part of a longer number', () => {
  for (const text of ['482915', '2018 4 8\n2 9 1 5', 'a 44 482915.', '4 8 482915']) {
    expect(problemOf(text, [CODE]), text).toBe('secret');
  }
  for (const text of ['1482915', '4829150', '4 8 2 9 1', '48291', '']) {
    expect(problemOf(text, [CODE]), text).toBeNull();
  }
});

describe('TC-R1-144-16 the parts of a tall screen', () => {
  test('TC-R1-144-16 a part has at most 8 fields, and each field is in 1 part', () => {
    const fields = Array.from({ length: 18 }, (_, index) => row(`f${String(index)}`, index * 80));
    const parts = partsOf(fields);
    expect(parts.map((part) => part.length)).toEqual([8, 8, 2]);
    expect(parts.flat()).toEqual(fields);
  });

  test('TC-R1-144-16 the fields of 1 row stay together', () => {
    const fields = Array.from({ length: 11 }, (_, index) =>
      row(`f${String(index)}`, Math.floor(index / 5) * 80, 60, (index % 5) * 210),
    );
    expect(partsOf(fields).map((part) => part.length)).toEqual([5, 6]);
  });

  test('TC-R1-144-16 a field far below starts a new part', () => {
    expect(partsOf([row('a', 0), row('b', 80), row('c', 2000)]).map((p) => p.length)).toEqual([
      2, 1,
    ]);
    expect(partsOf([])).toEqual([]);
  });

  test('TC-R1-144-16 the box in the picture is the box minus the corner, inside the picture', () => {
    const picture = { width: 800, height: 600 };
    expect(boxInPicture({ x: 110, y: 220, w: 50, h: 30 }, { x: 10, y: 20 }, 2, picture)).toEqual({
      x: 200,
      y: 400,
      w: 100,
      h: 60,
    });
    // A border that is out of the picture is cut.
    expect(boxInPicture({ x: 5, y: 290, w: 500, h: 50 }, { x: 10, y: 0 }, 2, picture)).toEqual({
      x: 0,
      y: 580,
      w: 800,
      h: 20,
    });
    // A box that is out of the picture has no place.
    expect(boxInPicture({ x: 900, y: 0, w: 5, h: 5 }, { x: 0, y: 0 }, 1, picture)).toBeUndefined();
  });
});

describe('TC-R1-144-15 the texts of a screen in parts', () => {
  test('TC-R1-144-15 each part keeps the Bengali title', () => {
    const read = parseDriveFile({
      ...(JSON.parse(readFileSync(EXAMPLE, 'utf8')) as object),
      texts: { x: { title: { en: 'Details', bn: 'বিবরণ' }, lead: 'Do this.' } },
    });
    if (!read.ok) throw new Error(read.message);
    const source = { general: readGeneralTexts(), drive: read.file };
    const title = (index: number, count: number) =>
      stepTextOf(source, { id: 'x', key: 'x' }, { index, count }).title;
    expect(title(0, 1)).toEqual({ en: 'Details', bn: 'বিবরণ' });
    expect(title(1, 2)).toEqual({ en: 'Details (part 2 of 2)', bn: 'বিবরণ (2/2)' });
  });
});

/** The command itself, with the guide of the fixtures (version 1). */
function runCheck(baseUrl: string): Promise<{ code: number; text: string }> {
  const cli = fileURLToPath(new URL('../guide/cli.ts', import.meta.url));
  const out = fileURLToPath(new URL('./fixtures/guides', import.meta.url));
  const args = [cli, '--check', '--base-url', baseUrl, '--drive', 't_guide', '--out', out];
  return new Promise((resolve) => {
    execFile(process.execPath, args, (error, stdout) => {
      resolve({ code: error === null ? 0 : Number(error.code), text: stdout });
    });
  });
}

describe('TC-R1-144-17 the command --check', () => {
  const answer = (configVersion: number | null | undefined, driveCode = 't_guide') => {
    const ad = { ...adAt(testAd({ driveCode }), C1), configVersion };
    return { status: 200, body: { now: C1, advertisements: [ad] } };
  };
  test.each<[string, { status: number; body: unknown }, number, string]>([
    ['the same version', answer(1), 0, 'the published version is 1'],
    ['a new version', answer(2), 1, 'make the guide again'],
    ['a server before R1-144', answer(undefined), 2, 'does not give the version'],
    ['another drive', answer(1, 't_other'), 2, 'no published version'],
    ['an answer with a wrong form', { status: 200, body: { a: 1 } }, 2, 'wrong form'],
    ['an error of the server', { status: 503, body: {} }, 2, '503'],
  ])('TC-R1-144-17 %s', async (_name, { status, body }, code, text) => {
    const server = createServer((_request, response) => {
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const result = await runCheck(`http://127.0.0.1:${String(port)}`);
      expect(result).toEqual({ code, text: expect.stringContaining(text) as string });
    } finally {
      server.close();
    }
  });
});

describe('TC-R1-144-17 the check of an old guide', () => {
  test.each<[number | null, number | 'no_version' | null, number]>([
    [4, 5, 1],
    [6, 5, 1],
    [5, 5, 0],
    [5, null, 2],
    [null, 5, 2],
    [5, 'no_version', 2],
  ])('TC-R1-144-17 guide %s, published %s: exit code %s', (guide, published, code) => {
    const result = checkGuide('t_guide', guide, published);
    expect(result.exitCode).toBe(code);
    expect(result.text).toContain('t_guide');
  });
});
