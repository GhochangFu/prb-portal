import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as json from '../src/json.js';
import { loadDriveConfig, loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import { SECRET_TEXT, committed, edited, getAt, removeAt, setAt, withRaw } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { driveBytes, drivePath, driveText } from './support/files.js';

vi.mock(import('../src/json.js'), async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, parseJson: vi.fn(real.parseJson) };
});

const CODE = 'kp_cons_2024';
const PATH = drivePath(CODE);
const FIXTURES = new URL('./fixtures/', import.meta.url);

function load(copy: FileCopy): DriveConfigResult {
  return loadDriveConfig(copy.bytes, copy.path);
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors;
}

function committedFile(): FileCopy {
  return { bytes: driveBytes(CODE), path: PATH };
}

/** Each object below the value (the value too) is frozen. */
function allFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return true;
  }
  return Object.isFrozen(value) && Object.values(value).every((child) => allFrozen(child));
}

/** The same data with the keys of each object in reverse order. */
function reversedKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(reversedKeys);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, child]) => [key, reversedKeys(child)]),
    );
  }
  return value;
}

beforeEach(() => {
  vi.mocked(json.parseJson).mockClear();
});

describe('the loader: the committed file', () => {
  it('TC-R1-10-01 loads the committed exam 32 file', () => {
    const result = load(committedFile());
    if (!result.ok) {
      throw new Error(JSON.stringify(result.errors));
    }
    expect(result.facts.driveCode).toBe('kp_cons_2024');
    expect(result.facts.version).toBe(1);
    expect(result.facts.formatVersion).toBe(1);
    expect(result.facts.opensAt).toBe('2024-03-01T00:00:01+05:30');
    expect(result.facts.opensAtInstant).toBe('2024-02-29T18:30:01.000Z');
    expect(result.facts.closesAt).toBe('2024-03-29T23:59:59+05:30');
    expect(result.facts.closesAtInstant).toBe('2024-03-29T18:29:59.000Z');
    expect(result.facts.editWindow).toEqual({
      opensAt: '2024-04-01T00:00:00+05:30',
      closesAt: '2024-04-07T23:59:59+05:30',
      opensAtInstant: '2024-03-31T18:30:00.000Z',
      closesAtInstant: '2024-04-07T18:29:59.000Z',
      maxEdits: 1,
      fields: [],
      categoryChanges: [],
    });
    expect(result.facts.esahaj).toEqual({ enabled: true, chargePaise: 2300 });
    expect(result.facts.names).toEqual({
      en: 'KP Constable / Lady Constable 2024',
      bn: 'কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
    });
    expect(result.facts.advertisementNo).toBe('KPCONSLADYCONS24');
    expect(result.facts.ageReferenceDate).toBe('2024-01-01');
    expect(allFrozen(result.rules)).toBe(true);
    expect(allFrozen(result.facts)).toBe(true);
    expect(result.rules.version).toBe('kp_cons_2024.v1');
    expect(result.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the loader: size, encoding and JSON', () => {
  const committedSize = (): number => driveBytes(CODE).length;

  it('TC-R1-10-02 the size limit', () => {
    const text = driveText(CODE);
    const padding = 1_048_576 - committedSize();
    expect(padding).toBeGreaterThan(0);
    // (a) exactly 1,048,576 bytes
    const exact = withRaw(text + ' '.repeat(padding), PATH);
    expect(exact.bytes.length).toBe(1_048_576);
    expect(load(exact).ok).toBe(true);
    // (b) 1 more byte, (c) 1,048,577 bytes that are not JSON
    const tooLarge = [
      withRaw(text + ' '.repeat(padding + 1), PATH),
      { bytes: new Uint8Array(1_048_577).fill(0x7b), path: PATH },
    ];
    for (const copy of tooLarge) {
      vi.mocked(json.parseJson).mockClear();
      expect(copy.bytes.length).toBe(1_048_577);
      expect(errorsOf(load(copy))).toEqual([
        { path: '', code: 'file_too_large', params: { max: 1048576 } },
      ]);
      expect(json.parseJson).toHaveBeenCalledTimes(0);
    }
    // (d) an empty file
    expect(errorsOf(load({ bytes: new Uint8Array(0), path: PATH }))).toEqual([
      { path: '', code: 'invalid_json', params: { line: 1, column: 1 } },
    ]);
  });

  it('TC-R1-10-03 bad JSON, duplicate keys and encodings', () => {
    const text = driveText(CODE);
    // (a)
    expect(errorsOf(load(withRaw('{"formatVersion": 1,}', PATH)))).toEqual([
      { path: '', code: 'invalid_json', params: { line: 1, column: 21 } },
    ]);
    // (b)
    const twice = text.replace(
      '"driveCode": "kp_cons_2024",',
      '"driveCode": "kp_cons_2024",\n  "driveCode": "wbp_cons_2024",',
    );
    expect(twice).not.toBe(text);
    const resultB = load(withRaw(twice, PATH));
    expect(resultB.ok).toBe(false);
    expect(errorsOf(resultB)).toEqual([{ path: 'driveCode', code: 'duplicate_key', params: {} }]);
    // (c)
    const rows = text.indexOf('"id": "fee_full"');
    expect(rows).toBeGreaterThan(0);
    const feeTwice =
      text.slice(0, rows) + '"applicationFee": 15000,\n          ' + text.slice(rows);
    const parsedTwice = load(withRaw(feeTwice, PATH));
    expect(errorsOf(parsedTwice)).toEqual([
      { path: 'rules.fee.rows[1].applicationFee', code: 'duplicate_key', params: {} },
    ]);
    // (d), (e), (f), (g)
    const encoded = new TextEncoder().encode(text);
    const at = text.indexOf('KP Constable');
    const bad = new Uint8Array([...encoded.slice(0, at), 0xc3, 0x28, ...encoded.slice(at + 2)]);
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...encoded]);
    const utf16 = new Uint8Array(Buffer.from(text, 'utf16le'));
    const zero = new Uint8Array([...encoded.slice(0, at + 2), 0x00, ...encoded.slice(at + 2)]);
    for (const bytes of [bad, bom, utf16, zero]) {
      const result = loadDriveConfig(bytes, PATH);
      expect(errorsOf(result)).toEqual([{ path: '', code: 'invalid_encoding', params: {} }]);
      const shown = JSON.stringify(result);
      expect(shown).not.toContain('wbp_cons_2024');
      expect(shown).not.toContain('KP Constable');
    }
    expect(JSON.stringify(resultB)).not.toContain('wbp_cons_2024');
  });
});

describe('the loader: keys', () => {
  const removable = [
    'formatVersion',
    'driveCode',
    'version',
    'names',
    'names.en',
    'names.bn',
    'advertisementNo',
    'opensAt',
    'closesAt',
    'ageReferenceDate',
    'esahaj',
    'esahaj.enabled',
    'esahaj.chargePaise',
    'rules',
    'editWindow.opensAt',
    'editWindow.closesAt',
    'editWindow.maxEdits',
  ];

  it.each(removable)('TC-R1-10-04 missing keys: %s', (key) => {
    const result = load(
      edited(CODE, (config) => {
        removeAt(config, key);
      }),
    );
    expect(errorsOf(result)).toEqual([{ path: key, code: 'missing', params: {} }]);
  });

  it('TC-R1-10-04 missing keys: the file {} and the copy without editWindow', () => {
    expect(errorsOf(load(withRaw('{}', PATH)))).toEqual(
      [
        'advertisementNo',
        'ageReferenceDate',
        'closesAt',
        'driveCode',
        'esahaj',
        'formatVersion',
        'names',
        'opensAt',
        'rules',
        'version',
      ].map((path) => ({ path, code: 'missing', params: {} })),
    );
    const without = load(
      edited(CODE, (config) => {
        removeAt(config, 'editWindow');
      }),
    );
    expect(without.ok && without.facts.editWindow).toBeNull();
  });

  it('TC-R1-10-05 unknown keys, also __proto__ and constructor', () => {
    const copies: [string, unknown][] = [
      ['ageProcedure', 'Get_ValidateDOB_WBPCons24'],
      ['sqlText', 'select * from MST_Category'],
      ['password', SECRET_TEXT],
      ['esahaj.vlePassword', SECRET_TEXT],
      ['checksumKey', SECRET_TEXT],
      ['dbConnection', `Server=x;Password=${SECRET_TEXT}`],
      ['__proto__', { polluted: true }],
      ['constructor', { prototype: { polluted: true } }],
    ];
    for (const [key, value] of copies) {
      const copy = edited(CODE, (config) => {
        setAt(config, key, value);
      });
      expect(new TextDecoder().decode(copy.bytes)).toContain(`"${key.split('.').pop() ?? ''}"`);
      const result = load(copy);
      expect(errorsOf(result), key).toEqual([{ path: key, code: 'unknown_key', params: {} }]);
      const shown = JSON.stringify(result);
      expect(shown).not.toContain(SECRET_TEXT);
      expect(shown).not.toContain('Get_ValidateDOB_WBPCons24');
      expect(shown).not.toContain('select');
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
    }
  });
  it('TC-R1-10-05 an unknown key of more than 64 characters gives 1 error at its object', () => {
    const key = `k${'x'.repeat(64)}`;
    const result = load(
      edited(CODE, (config) => {
        setAt(config, key, 1);
        setAt(config, `esahaj.${key}`, 1);
      }),
    );
    expect(errorsOf(result)).toEqual([
      { path: '', code: 'unknown_key', params: {} },
      { path: 'esahaj', code: 'unknown_key', params: {} },
    ]);
    expect(JSON.stringify(result)).not.toContain(key);
  });
});

describe('the loader: format version, version and drive code', () => {
  it.each([
    [1, null],
    [2, { path: 'formatVersion', code: 'unsupported_format_version', params: { supported: [1] } }],
    [0, { path: 'formatVersion', code: 'invalid_value', params: {} }],
    ['1', { path: 'formatVersion', code: 'invalid_value', params: {} }],
    [null, { path: 'formatVersion', code: 'invalid_value', params: {} }],
  ])('TC-R1-10-06 formatVersion %j', (value, error) => {
    const result = load(
      edited(CODE, (config) => {
        setAt(config, 'formatVersion', value);
      }),
    );
    expect(errorsOf(result)).toEqual(error === null ? [] : [error]);
    expect(result.ok).toBe(error === null);
  });

  it.each([1, 999999])('TC-R1-10-06 version %j is valid', (version) => {
    const result = load(
      edited(
        CODE,
        (config) => {
          setAt(config, 'version', version);
          setAt(config, 'rules.version', `${CODE}.v${String(version)}`);
        },
        drivePath(CODE, `v${String(version)}.json`),
      ),
    );
    expect(result.ok).toBe(true);
    expect(result.ok && result.facts.version).toBe(version);
    expect(result.ok && result.rules.version).toBe(`${CODE}.v${String(version)}`);
  });

  it.each([0, -1, 1.5, '1', 1000000])('TC-R1-10-06 version %j is not valid', (version) => {
    const result = load(
      edited(CODE, (config) => {
        setAt(config, 'version', version);
      }),
    );
    expect(errorsOf(result)).toEqual([{ path: 'version', code: 'invalid_value', params: {} }]);
  });

  const valid = ['a', `a${'b'.repeat(52)}`];
  const invalid = [
    `a${'b'.repeat(53)}`,
    'KP_CONS_2024',
    'kp-cons-2024',
    '1kp',
    '',
    'kp_cons_2024 ',
    'kp;drop database prb_central',
    'কলকাতা',
  ];

  it.each([...valid, ...invalid])('TC-R1-10-07 driveCode %j', (code) => {
    const result = load(
      edited(
        CODE,
        (config) => {
          setAt(config, 'driveCode', code);
          setAt(config, 'rules.version', `${code}.v1`);
        },
        `drives/${code}/v1.json`,
      ),
    );
    if (valid.includes(code)) {
      expect(errorsOf(result)).toEqual([]);
      expect(result.ok && result.facts.driveCode).toBe(code);
    } else {
      expect(errorsOf(result)).toEqual([{ path: 'driveCode', code: 'invalid_value', params: {} }]);
    }
  });

  it('TC-R1-10-08 file name, drive code and version do not agree', () => {
    // (a)
    expect(
      errorsOf(
        load(
          edited(CODE, (config) => {
            setAt(config, 'driveCode', 'wbp_cons_2024');
          }),
        ),
      ),
    ).toEqual([{ path: 'driveCode', code: 'file_name_mismatch', params: { expected: CODE } }]);
    // (b)
    expect(errorsOf(load(edited(CODE, () => undefined, drivePath(CODE, 'v2.json'))))).toEqual([
      { path: 'version', code: 'file_name_mismatch', params: { expected: 2 } },
    ]);
    // (c)
    expect(
      errorsOf(
        load(
          edited(CODE, (config) => {
            setAt(config, 'rules.version', `${CODE}.v2`);
          }),
        ),
      ),
    ).toEqual([
      {
        path: 'rules.version',
        code: 'rules_version_mismatch',
        params: { expected: 'kp_cons_2024.v1' },
      },
    ]);
  });

  it.each(['v01.json', 'V1.json', 'v1.json.bak', '1.json', 'v1.candidates.json'])(
    'TC-R1-10-08 (d) the file name %s gives invalid_file_name, and the content is not checked',
    (name) => {
      vi.mocked(json.parseJson).mockClear();
      expect(errorsOf(load({ bytes: driveBytes(CODE), path: drivePath(CODE, name) }))).toEqual([
        { path: '', code: 'invalid_file_name', params: {} },
      ]);
      expect(errorsOf(load(withRaw('not json', drivePath(CODE, name))))).toEqual([
        { path: '', code: 'invalid_file_name', params: {} },
      ]);
      expect(json.parseJson).toHaveBeenCalledTimes(0);
    },
  );

  it('TC-R1-10-08 (d) a path without a folder gives invalid_file_name', () => {
    expect(errorsOf(load({ bytes: driveBytes(CODE), path: 'v1.json' }))).toEqual([
      { path: '', code: 'invalid_file_name', params: {} },
    ]);
  });
});

describe('the loader never throws', () => {
  it.each(['null', '[]', '42', '"text"'])('TC-R1-10-18 (a) the text %s', (text) => {
    expect(errorsOf(load(withRaw(text, PATH)))).toEqual([
      { path: '', code: 'invalid_value', params: {} },
    ]);
  });

  it('TC-R1-10-18 (b) 100,000 "[" characters', () => {
    let text = '';
    for (let index = 0; index < 100_000; index += 1) {
      text += '[';
    }
    const started = performance.now();
    const result = load(withRaw(text, PATH));
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(errorsOf(result)).toEqual([{ path: '', code: 'too_deep', params: { max: 64 } }]);
  });

  it('TC-R1-10-18 (c) a name of 900,000 characters', () => {
    const copy = edited(CODE, (config) => {
      setAt(config, 'names.en', 'A'.repeat(900_000));
    });
    expect(copy.bytes.length).toBeLessThan(1_048_576);
    const result = load(copy);
    expect(errorsOf(result)).toEqual([
      { path: 'names.en', code: 'too_long', params: { max: 200 } },
    ]);
    expect(JSON.stringify(result)).not.toContain('A'.repeat(65));
  });

  it('TC-R1-10-18 (d) the bytes do not change', () => {
    const buffer = readFileSync(new URL(`../../../drives/${CODE}/v1.json`, import.meta.url));
    const copy = Buffer.from(buffer);
    expect(load({ bytes: buffer, path: PATH }).ok).toBe(true);
    expect(buffer.equals(copy)).toBe(true);
  });

  it('TC-R1-10-18 (e) the time zone does not change the result', () => {
    const before = process.env.TZ;
    try {
      process.env.TZ = 'UTC';
      const utc = load(committedFile());
      process.env.TZ = 'Asia/Kolkata';
      const kolkata = load(committedFile());
      expect(kolkata).toEqual(utc);
      expect(utc.ok).toBe(true);
    } finally {
      if (before === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = before;
      }
    }
  });

  it('TC-R1-10-18 no error object has a message or a stack key', () => {
    const inputs: FileCopy[] = [
      withRaw('', PATH),
      withRaw('{', PATH),
      withRaw('{}', PATH),
      withRaw('null', PATH),
      { bytes: new Uint8Array([0xff]), path: PATH },
      { bytes: driveBytes(CODE), path: 'x.json' },
      edited(CODE, (config) => {
        setAt(config, 'rules', { form: 1 });
      }),
      edited(CODE, (config) => {
        setAt(config, 'opensAt', 1);
      }),
    ];
    for (const input of inputs) {
      const result = load(input);
      expect(result.ok).toBe(false);
      for (const error of errorsOf(result)) {
        expect(Object.keys(error as object).sort()).toEqual(['code', 'params', 'path']);
      }
    }
  });
});

describe('the loader: canonical text and content hash', () => {
  it('TC-R1-10-19 canonical text and content hash', () => {
    const a = load(committedFile());
    // (b) other key order, no white space, 1.0 for formatVersion
    const reordered = JSON.stringify(reversedKeys(committed(CODE))).replace(
      /"formatVersion":1(?=[,}])/,
      '"formatVersion":1.0',
    );
    expect(reordered).toContain('"formatVersion":1.0');
    const b = load(withRaw(reordered, PATH));
    // (c) bands 0 and 1 swapped
    const c = load(
      edited(CODE, (config) => {
        const bands = getAt(config, 'rules.age.bands') as unknown[];
        const first = bands[0];
        bands[0] = bands[1];
        bands[1] = first;
      }),
    );
    // (d) 1 character of names.en changed
    const d = load(
      edited(CODE, (config) => {
        setAt(config, 'names.en', 'KP Constable / Lady Constable 2025');
      }),
    );
    if (!a.ok || !b.ok || !c.ok || !d.ok) {
      throw new Error('a copy did not load');
    }
    expect(b.canonicalText).toBe(a.canonicalText);
    expect(b.contentHash).toBe(a.contentHash);
    expect(c.contentHash).not.toBe(a.contentHash);
    expect(d.contentHash).not.toBe(a.contentHash);
    expect(a.canonicalText).toContain('"bn":"কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪"');
    expect(a.canonicalText).not.toContain('\\u09');
    // (e) the fixture
    const source = new Uint8Array(readFileSync(new URL('minimal.json', FIXTURES)));
    const e = loadDriveConfig(source, 'drives/test_min/v1.json');
    if (!e.ok) {
      throw new Error(JSON.stringify(e.errors));
    }
    const canonical = readFileSync(new URL('minimal.canonical.json', FIXTURES));
    expect(Buffer.from(e.canonicalText, 'utf8').equals(canonical)).toBe(true);
    expect(e.contentHash).toBe(
      readFileSync(new URL('minimal.sha256', FIXTURES), 'utf8').slice(0, 64),
    );
  });

  it('TC-R1-10-19 rules and facts come from the canonical text: the key order is sorted', () => {
    const a = load(committedFile());
    const b = load(withRaw(JSON.stringify(reversedKeys(committed(CODE))), PATH));
    if (!a.ok || !b.ok) {
      throw new Error('a copy did not load');
    }
    expect(JSON.stringify(b.rules)).toBe(JSON.stringify(a.rules));
    expect(JSON.stringify(b.facts)).toBe(JSON.stringify(a.facts));
    expect(Object.keys(a.rules.fee.rows[0]?.channels ?? {})).toEqual(['esahaj', 'online']);
  });

  it('TC-R1-10-19 loadDriveConfigText loads a canonical text with the same result', () => {
    const a = load(committedFile());
    if (!a.ok) {
      throw new Error('the committed file did not load');
    }
    const again = loadDriveConfigText(a.canonicalText);
    expect(again).toEqual(a);
    expect(errorsOf(loadDriveConfigText('{'))).toEqual([
      { path: '', code: 'invalid_json', params: { line: 1, column: 2 } },
    ]);
    expect(errorsOf(loadDriveConfigText('{"a":1,"a":1,"a":1}'))).toEqual([
      { path: 'a', code: 'duplicate_key', params: {} },
      { path: 'a', code: 'duplicate_key', params: {} },
    ]);
    const tooLarge = `${a.canonicalText}${' '.repeat(1_048_577 - a.canonicalText.length)}`;
    expect(errorsOf(loadDriveConfigText(tooLarge))).toEqual([
      { path: '', code: 'file_too_large', params: { max: 1048576 } },
    ]);
  });

  it('TC-R1-10-19 (helpers) the test copy keeps the committed values', () => {
    const config: JsonObject = committed(CODE);
    expect(getAt(config, 'rules.fee.rows[1].id')).toBe('fee_full');
  });
});

describe('TC-R1-10-91 the loader and an integer outside the safe range', () => {
  it('TC-R1-10-91 version 9007199254740993 gives invalid_json, not invalid_value', () => {
    const text = driveText(CODE).replace('"version": 1,', '"version": 9007199254740993,');
    expect(text).toContain('9007199254740993');
    const result = load(withRaw(text, PATH));
    expect(result.ok).toBe(false);
    expect(errorsOf(result)).toEqual([
      { path: '', code: 'invalid_json', params: { line: 4, column: 14 } },
    ]);
  });
});
