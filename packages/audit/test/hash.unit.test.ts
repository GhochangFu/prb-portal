// auditHash and the canonical text (design 14.3): the TypeScript copy of the database function
// audit_row_hash. The text is the jsonb::text of the hash columns of the row.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import {
  AUDIT_CHANGE_COLUMNS,
  AUDIT_EVENT_COLUMNS,
  JsonNumber,
  auditHash,
  auditLine,
  canonicalJson,
  parseAuditLine,
  parseLossless,
  type AuditRow,
  type JsonValue,
} from '../src/index.js';
import { CHANGE_ROW, EVENT_ROW } from './fixed-rows.js';

// Made 1 time with the database function: a test container with state A (startAuditWorld,
// stateA), as the superuser on prb_central,
// `select audit_row_hash('audit_event', $1::jsonb)` with $1 = EVENT_DB_JSON of fixed-rows.ts
// (the row of TC-R1-03-52 with id, seq, txid as numbers, linked_at '2026-12-06T04:46:00+00:00'
// and recorded_at '2026-12-06T04:45:30.123456+00:00').
const EXPECTED_EVENT = 'e190c591d95b0754c52dcb4724af2b276005d401a6be3cc30d3d23b9d28f2aca';
// Made the same way: `select audit_row_hash('audit_change', $1::jsonb)` with $1 = CHANGE_DB_JSON
// of fixed-rows.ts.
const EXPECTED_CHANGE = 'fffa1315b0d1774fe3a89dc5201c7a4e3138c0d2821329cc0d9aa6ce67247ce3';

const COMMON = [
  'id',
  'seq',
  'prev_hash',
  'linked_at',
  'recorded_at',
  'db_user',
  'txid',
  'request_id',
  'actor_id',
  'actor_role',
  'ip',
  'device',
  'reason',
  'order_no',
];

// 1 other value for each hash column.
const CHANGED: Record<string, unknown> = {
  id: '7009',
  seq: 9,
  prev_hash: '3'.repeat(64),
  linked_at: '2026-12-06T04:46:00.000001Z',
  recorded_at: '2026-12-06T04:45:30.123457Z',
  db_user: 'prb_owner',
  txid: '1003',
  request_id: 'req-0003',
  actor_id: 'cand-0002',
  actor_role: 'prb_user',
  ip: '203.0.113.8',
  device: 'Y',
  reason: 'ভুল সংশোধন২',
  order_no: 'PRB/2026/ORD-1',
  action: 'application.create',
  object_type: 'payment',
  object_id: 'A-0002',
  old_value: { b: 2, a: 'রহিম' },
  new_value: {},
  table_name: 'payment',
  operation: 'DELETE',
  row_key: { application_no: 'A-0002' },
  old_row: { application_no: 'A-0001', name: 'Rahim Sk', fee: 101 },
  new_row: null,
};

// The row without the keys.
function without(row: Readonly<Record<string, unknown>>, ...keys: string[]): AuditRow {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// The column list of the table in audit_row_hash of a migration file.
function sqlColumns(file: string, table: string): string[] {
  const text = readFileSync(new URL(`../../db/migrations/${file}`, import.meta.url), 'utf8');
  const start = text.indexOf(`p_table = '${table}' then`);
  expect(start, `${file} ${table}`).toBeGreaterThan(0);
  const list = /array\[([^\]]*)\]/.exec(text.slice(start))?.[1] ?? '';
  return [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1] ?? '');
}

describe('auditHash', () => {
  it('TC-R1-03-52 the fixed audit_event row gives the value of audit_row_hash', () => {
    expect(auditHash(EVENT_ROW)).toBe(EXPECTED_EVENT);
  });

  it('TC-R1-03-52 the fixed audit_change row gives the value of audit_row_hash', () => {
    expect(auditHash(CHANGE_ROW)).toBe(EXPECTED_CHANGE);
  });

  it('TC-R1-03-52 the 19 hash columns of each table are the columns of audit_row_hash', () => {
    const event = [...COMMON, 'action', 'object_type', 'object_id', 'old_value', 'new_value'];
    const change = [...COMMON, 'table_name', 'operation', 'row_key', 'old_row', 'new_row'];
    expect(AUDIT_EVENT_COLUMNS).toEqual(event);
    expect(AUDIT_CHANGE_COLUMNS).toEqual(change);
    for (const file of ['central/0002_audit_log.sql', 'drive/0002_audit_log.sql']) {
      expect(sqlColumns(file, 'audit_event')).toEqual(event);
      expect(sqlColumns(file, 'audit_change')).toEqual(change);
    }
  });

  it.each([
    ['audit_event', EVENT_ROW, EXPECTED_EVENT],
    ['audit_change', CHANGE_ROW, EXPECTED_CHANGE],
  ] as const)(
    'TC-R1-03-52 1 change of each of the 19 fields of %s gives another value',
    (table, row, expected) => {
      const columns = table === 'audit_event' ? AUDIT_EVENT_COLUMNS : AUDIT_CHANGE_COLUMNS;
      expect(columns).toHaveLength(19);
      const seen = new Set<string>([expected]);
      for (const column of columns) {
        expect(CHANGED[column], column).toBeDefined();
        expect(CHANGED[column], column).not.toEqual(row[column]);
        const value = auditHash({ ...row, [column]: CHANGED[column] });
        expect(value, column).toMatch(/^[0-9a-f]{64}$/);
        expect(seen.has(value), column).toBe(false);
        seen.add(value);
      }
      expect(seen.size).toBe(20);
    },
  );

  it('TC-R1-03-52 a null in a JSON column and a JSON null give the same value', () => {
    expect(auditHash({ ...EVENT_ROW, new_value: parseLossless('null') })).toBe(EXPECTED_EVENT);
  });

  it('TC-R1-03-52 the key order of old_value does not change the value', () => {
    const row = { ...EVENT_ROW, old_value: { a: 'রহিম', b: 1 } };
    expect(auditHash(row)).toBe(EXPECTED_EVENT);
    expect(auditHash(row)).toBe(auditHash(EVENT_ROW));
  });

  it('TC-R1-03-52 a column that is not a hash column does not change the value', () => {
    expect(auditHash({ ...EVENT_ROW, hash: 'f'.repeat(64), later_column: 1 })).toBe(EXPECTED_EVENT);
    expect(auditHash({ ...CHANGE_ROW, hash: null, action: 'x' })).toBe(EXPECTED_CHANGE);
  });

  it('TC-R1-03-52 a missing key is null', () => {
    expect(auditHash(without(EVENT_ROW, 'order_no', 'new_value'))).toBe(EXPECTED_EVENT);
  });

  it('TC-R1-03-52 the table is audit_change when the row has the key operation', () => {
    const noOperation = without(CHANGE_ROW, 'operation');
    expect(auditHash(noOperation)).not.toBe(auditHash({ ...noOperation, operation: null }));
    expect(auditHash({ ...EVENT_ROW, operation: 'INSERT' })).not.toBe(EXPECTED_EVENT);
  });

  // The caller that knows the table gives it: a later column named operation of audit_event does
  // not make the row an audit_change row.
  it('TC-R1-03-52 (explicit table) the given table chooses the hash columns, not the key operation', () => {
    expect(auditHash({ ...EVENT_ROW, operation: 'INSERT' }, 'audit_event')).toBe(EXPECTED_EVENT);
    expect(auditHash({ ...EVENT_ROW, operation: null }, 'audit_event')).toBe(EXPECTED_EVENT);
    expect(auditHash(EVENT_ROW, 'audit_event')).toBe(EXPECTED_EVENT);
    expect(auditHash(CHANGE_ROW, 'audit_change')).toBe(EXPECTED_CHANGE);
    expect(auditHash(without(CHANGE_ROW, 'operation'), 'audit_change')).toBe(
      auditHash({ ...CHANGE_ROW, operation: null }),
    );
    const line = JSON.parse(
      auditLine({ ...EVENT_ROW, operation: 'INSERT', hash: 'h' }, 'audit_event'),
    ) as Record<string, unknown>;
    expect(Object.keys(line).sort()).toEqual([...AUDIT_EVENT_COLUMNS, 'hash'].sort());
    expect(auditLine({ ...EVENT_ROW, operation: 'INSERT', hash: 'h' }, 'audit_event')).toBe(
      auditLine({ ...EVENT_ROW, hash: 'h' }),
    );
  });

  it('TC-R1-03-52 id, seq and txid as digits, safe integers, bigints and JSON numbers', () => {
    const forms: AuditRow[] = [
      { ...EVENT_ROW, id: 7007, seq: '7', txid: 1001 },
      { ...EVENT_ROW, id: 7007n, seq: 7n, txid: 1001n },
      { ...EVENT_ROW, id: new JsonNumber('7007'), seq: new JsonNumber('7'), txid: '1001' },
    ];
    for (const row of forms) expect(auditHash(row)).toBe(EXPECTED_EVENT);
  });

  it('TC-R1-03-52 timestamps with Z or +00:00, with or without zeros in the fraction', () => {
    const forms: AuditRow[] = [
      { ...EVENT_ROW, linked_at: '2026-12-06T04:46:00Z' },
      { ...EVENT_ROW, linked_at: '2026-12-06T04:46:00+00:00' },
      { ...EVENT_ROW, linked_at: '2026-12-06T04:46:00.0Z' },
      { ...EVENT_ROW, recorded_at: '2026-12-06T04:45:30.123456+00:00' },
    ];
    for (const row of forms) expect(auditHash(row)).toBe(EXPECTED_EVENT);
    expect(auditHash({ ...CHANGE_ROW, linked_at: '2026-12-06T04:47:00.5+00:00' })).toBe(
      EXPECTED_CHANGE,
    );
    expect(auditHash({ ...CHANGE_ROW, linked_at: '2026-12-06T04:47:00.50Z' })).toBe(
      EXPECTED_CHANGE,
    );
  });

  it.each([
    ['a Date', { linked_at: new Date('2026-12-06T04:46:00Z') }],
    ['a time with a space', { linked_at: '2026-12-06 04:46:00+00' }],
    ['a time without a zone', { linked_at: '2026-12-06T04:46:00' }],
    ['a time in another zone', { recorded_at: '2026-12-06T10:15:30.123456+05:30' }],
    ['a time with 7 fraction digits', { recorded_at: '2026-12-06T04:45:30.1234567Z' }],
    ['a time with an empty fraction', { recorded_at: '2026-12-06T04:45:30.Z' }],
    ['month 13', { linked_at: '2026-13-06T04:46:00Z' }],
    ['31 November', { linked_at: '2026-11-31T04:46:00Z' }],
    ['29 February 2026', { linked_at: '2026-02-29T04:46:00Z' }],
    ['hour 24', { linked_at: '2026-12-06T24:00:00Z' }],
    ['second 60', { linked_at: '2026-12-06T04:46:60Z' }],
    ['year 0', { linked_at: '0000-12-06T04:46:00Z' }],
    ['a 5-digit year', { linked_at: '10000-12-06T04:46:00Z' }],
    ['a time as a number', { linked_at: 1796532360000 }],
    ['an id with a fraction', { id: 7007.5 }],
    ['an id above the safe integers', { id: 2 ** 53 }],
    ['an id as text with a letter', { id: '7007a' }],
    ['an id as an empty text', { id: '' }],
    ['an id above bigint', { id: 2n ** 63n }],
    ['an id as a JSON number with a fraction', { id: new JsonNumber('7007.0') }],
    ['an id as a boolean', { id: true }],
    ['a text column as a number', { device: 7 }],
    ['a text column as an object', { reason: { text: 'x' } }],
    ['a text column with a lone surrogate', { device: 'X\ud800' }],
    ['a JSON number written with an exponent', { old_value: { a: 1e21 } }],
    ['a small JSON number written with an exponent', { old_value: { a: 5e-7 } }],
    ['NaN in a JSON column', { old_value: { a: Number.NaN } }],
    ['Infinity in a JSON column', { new_value: [Number.POSITIVE_INFINITY] }],
    ['a bigint in a JSON column', { old_value: { a: 1n } }],
    ['a Date in a JSON column', { old_value: { at: new Date(0) } }],
    ['a Map in a JSON column', { old_value: new Map() }],
    ['undefined in a JSON column', { old_value: { a: undefined } }],
    ['a function in a JSON column', { new_value: { f: () => 1 } }],
    ['a lone surrogate in a JSON key', { old_value: { ['\udc00']: 1 } }],
  ] as const)('TC-R1-03-52 %s is refused with a TypeError', (_name, change) => {
    expect(() => auditHash({ ...EVENT_ROW, ...change })).toThrow(TypeError);
  });
});

describe('auditLine and parseAuditLine', () => {
  it('TC-R1-03-52 a line is the canonical text of the hash columns and hash', () => {
    const hash = auditHash(EVENT_ROW);
    const line = auditLine({ ...EVENT_ROW, hash, later_column: 'x' });
    expect(line).toBe(
      '{"id": 7007, "ip": "203.0.113.7", "seq": 7, "hash": "' +
        hash +
        '", "txid": 1001, "action": "application.update", "device": "X", "reason": "ভুল সংশোধন", "db_user": "prb_app", "actor_id": "cand-0001", "order_no": null, "linked_at": "2026-12-06T04:46:00+00:00", "new_value": null, "object_id": "A-0001", "old_value": {"a": "রহিম", "b": 1}, "prev_hash": "' +
        '1'.repeat(64) +
        '", "actor_role": "candidate", "request_id": "req-0001", "object_type": "application", "recorded_at": "2026-12-06T04:45:30.123456+00:00"}',
    );
    const columns = without(parseAuditLine(line), 'hash') as JsonValue;
    expect(sha256(canonicalJson(columns))).toBe(hash);
  });

  it('TC-R1-03-52 a line of each table can be read back without loss', () => {
    for (const row of [EVENT_ROW, CHANGE_ROW]) {
      const line = auditLine({ ...row, hash: auditHash(row) });
      const back = parseAuditLine(line);
      expect(auditHash(back)).toBe(auditHash(row));
      expect(back.hash).toBe(auditHash(row));
      expect(auditLine(back)).toBe(line);
    }
    const back = parseAuditLine('{"id": 9007199254740993, "old_value": {"fee": 100.50}}');
    expect(back.id).toEqual(new JsonNumber('9007199254740993'));
    expect(canonicalJson(back.old_value as JsonValue)).toBe('{"fee": 100.50}');
  });

  it('TC-R1-03-52 a line that is not a JSON object is refused', () => {
    for (const line of ['[]', '1', 'null', '"x"']) {
      expect(() => parseAuditLine(line), line).toThrow(TypeError);
    }
    expect(() => parseAuditLine('{"id": 1')).toThrow(SyntaxError);
  });
});

describe('canonicalJson (the jsonb::text rules)', () => {
  it('TC-R1-03-52 keys in order of UTF-8 byte length, then bytes', () => {
    expect(canonicalJson(parseLossless('{"b": 1, "aa": 2}'))).toBe('{"b": 1, "aa": 2}');
    expect(canonicalJson(parseLossless('{"aa": 1, "b": 2}'))).toBe('{"b": 2, "aa": 1}');
    // From the database: '{"ক": 1, "zz": 2, "a": 3, "é": 4, "ab": 5}'::jsonb::text.
    expect(canonicalJson({ ক: 1, zz: 2, a: 3, é: 4, ab: 5 })).toBe(
      '{"a": 3, "ab": 5, "zz": 2, "é": 4, "ক": 1}',
    );
    // é is 1 UTF-16 unit and 2 bytes; 😀 is 2 UTF-16 units and 4 bytes.
    expect(canonicalJson({ '😀': 1, ক: 2, é: 3, ab: 4, z: 5 })).toBe(
      '{"z": 5, "ab": 4, "é": 3, "ক": 2, "😀": 1}',
    );
    expect(canonicalJson({ '\u{ffff}': 1, '\u{10000}': 2, abc: 3, 'ab\u{ffff}': 4 })).toBe(
      '{"abc": 3, "\u{ffff}": 1, "\u{10000}": 2, "ab\u{ffff}": 4}',
    );
    // The same byte length (4), but UTF-16 order differs from byte order: 😀 is D83D DE00 in
    // UTF-16 and F0 9F 98 80 in UTF-8; U+E000 then 'a' is E000 0061 and EE 80 80 61.
    expect(canonicalJson({ '😀': 1, '\u{e000}a': 2 })).toBe('{"\u{e000}a": 2, "😀": 1}');
  });

  it('TC-R1-03-52 empty and nested objects and arrays', () => {
    expect(canonicalJson({})).toBe('{}');
    expect(canonicalJson([])).toBe('[]');
    expect(
      canonicalJson(parseLossless('{"x":[1,{"bb":[],"a":{}},[[]],null,true,false],"c":{}}')),
    ).toBe('{"c": {}, "x": [1, {"a": {}, "bb": []}, [[]], null, true, false]}');
    expect(canonicalJson(parseLossless('{"__proto__": {"a": 1}}'))).toBe('{"__proto__": {"a": 1}}');
  });

  it('TC-R1-03-52 strings are escaped as in jsonb::text', () => {
    expect(canonicalJson('\u0001\n"ক')).toBe('"\\u0001\\n\\"ক"');
    expect(canonicalJson('\b\f\n\r\t"\\')).toBe('"\\b\\f\\n\\r\\t\\"\\\\"');
    expect(canonicalJson('\u0000\u001f\u000b')).toBe('"\\u0000\\u001f\\u000b"');
    // jsonb::text writes U+007F, '/', U+2028, U+2029 and non-ASCII characters as they are.
    expect(canonicalJson('\u007f/\u2028\u2029é😀')).toBe('"\u007f/\u2028\u2029é😀"');
    expect(canonicalJson({ 'k\u0001/': '\u007f' })).toBe('{"k\\u0001/": "\u007f"}');
  });

  it('TC-R1-03-52 a string with a lone surrogate is refused (jsonb cannot hold it)', () => {
    for (const value of ['\ud800', 'a\udc00b', ['\ud83d'], { k: '\udfff' }]) {
      expect(() => canonicalJson(value)).toThrow(TypeError);
    }
  });

  it('TC-R1-03-52 numbers keep their source text through parseLossless', () => {
    expect(canonicalJson(parseLossless('100.50'))).toBe('100.50');
    expect(canonicalJson(parseLossless('9007199254740993'))).toBe('9007199254740993');
    expect(canonicalJson(parseLossless('[-12, 0, 0.1, -3.250]'))).toBe('[-12, 0, 0.1, -3.250]');
    const parsed = parseLossless('{"n": 100.50}') as Record<string, unknown>;
    expect(parsed.n).toBeInstanceOf(JsonNumber);
    expect((parsed.n as JsonNumber).source).toBe('100.50');
  });

  // Each expected text is the jsonb::text of the source in PostgreSQL 16 ($1::jsonb::text).
  it.each([
    ['1e21', '1000000000000000000000'],
    ['-0', '0'],
    ['-0.0', '0.0'],
    ['1.50E+1', '15.0'],
    ['1e-7', '0.0000001'],
    ['12.340e1', '123.40'],
    ['1.5e-3', '0.0015'],
    ['1E2', '100'],
    ['0e5', '0'],
    ['0.0e-3', '0.0000'],
    ['-1.0e-2', '-0.010'],
    ['123456789e-20', '0.00000000000123456789'],
    ['5e+0', '5'],
    ['0E-0', '0'],
    ['0.05', '0.05'],
  ])('TC-R1-03-52 the JSON number %s is written as jsonb writes it (%s)', (source, text) => {
    expect(canonicalJson(new JsonNumber(source))).toBe(text);
    expect(canonicalJson(parseLossless(`[${source}]`))).toBe(`[${text}]`);
  });

  it('TC-R1-03-52 the limits of numeric: what jsonb refuses is refused', () => {
    expect(canonicalJson(new JsonNumber('1e131071'))).toBe(`1${'0'.repeat(131071)}`);
    expect(canonicalJson(new JsonNumber('1e-16383'))).toBe(`0.${'0'.repeat(16382)}1`);
    expect(canonicalJson(new JsonNumber('0e131072'))).toBe('0');
    for (const source of ['1e131072', '1e-16384', '1.0e-16383', '0e-16384', '0e99999999999']) {
      expect(() => canonicalJson(new JsonNumber(source)), source).toThrow(TypeError);
    }
  });

  it('TC-R1-03-52 plain numbers are written as String(n); an exponent is refused', () => {
    expect(canonicalJson({ a: 0.1, b: -0, c: 100.5, d: -7, e: 2 ** 53 + 2 })).toBe(
      '{"a": 0.1, "b": 0, "c": 100.5, "d": -7, "e": 9007199254740994}',
    );
    for (const n of [1e21, 5e-7, -1e-7, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(() => canonicalJson(n), String(n)).toThrow(TypeError);
    }
  });

  it('TC-R1-03-52 a JsonNumber is only the text of a JSON number', () => {
    for (const source of ['01', '1.', '.5', '+1', '1e', 'NaN', ' 1', '1 ', '0x10', '', '--1']) {
      expect(() => new JsonNumber(source), source).toThrow(TypeError);
    }
    expect(new JsonNumber('-1.50e+3').source).toBe('-1.50e+3');
  });
});

// JSON.parse with the source text of each number: the results that parseLossless must keep.
function reference(text: string): unknown {
  return JSON.parse(text, (_key: string, parsed: unknown, context?: { source?: string }) =>
    typeof parsed === 'number' ? new JsonNumber(context?.source ?? '') : parsed,
  );
}

describe('parseLossless and canonicalJson without recursion', () => {
  it('TC-R1-03-52 a value of depth 20000 is read and written without a stack overflow', () => {
    const depth = 20000;
    const arrays = '['.repeat(depth) + ']'.repeat(depth);
    expect(canonicalJson(parseLossless(arrays))).toBe(arrays);
    const objects = '{"a":'.repeat(depth) + '[1.50]' + '}'.repeat(depth);
    const written = '{"a": '.repeat(depth) + '[1.50]' + '}'.repeat(depth);
    expect(canonicalJson(parseLossless(objects))).toBe(written);
    const row = { ...CHANGE_ROW, new_row: parseLossless(objects) };
    expect(auditHash(row)).toMatch(/^[0-9a-f]{64}$/);
    expect(auditHash(parseAuditLine(auditLine({ ...row, hash: 'x' })))).toBe(auditHash(row));
  });

  // A value that holds itself has no JSON text. The writer refuses it with a TypeError; a value
  // that is used 2 times but does not hold itself is written. The cyclic values are written in a
  // worker thread that the test stops after 10 s: a writer that does not stop must not stop the
  // test run.
  it('TC-R1-03-52 (cycle) a cyclic value is refused with a TypeError; a shared value is written', async () => {
    const shared = { a: 1 };
    expect(canonicalJson({ x: shared, y: [shared, shared] })).toBe(
      '{"x": {"a": 1}, "y": [{"a": 1}, {"a": 1}]}',
    );
    const deep = parseLossless('{"a":'.repeat(20000) + '1' + '}'.repeat(20000));
    expect(canonicalJson([deep, deep])).toHaveLength(2 * 20000 * 7 + 6);

    const code = `
      const { parentPort, workerData } = require('node:worker_threads');
      import(workerData.url).then(({ canonicalJson }) => {
        const array = [1];
        array.push(array);
        const object = { b: 1 };
        object.inner = { list: [object] };
        const results = [];
        for (const value of [array, object]) {
          try {
            canonicalJson(value);
            results.push('written');
          } catch (error) {
            results.push(error.name);
          }
        }
        parentPort.postMessage(results);
      });`;
    const url = new URL('../src/canonical-json.ts', import.meta.url).href;
    const worker = new Worker(code, { eval: true, workerData: { url } });
    let timer: NodeJS.Timeout | undefined;
    try {
      const results = await Promise.race([
        new Promise((resolve, reject) => {
          worker.once('message', resolve);
          worker.once('error', reject);
        }),
        new Promise((resolve) => {
          timer = setTimeout(() => {
            resolve('no result in 10 s');
          }, 10_000);
        }),
      ]);
      expect(results).toEqual(['TypeError', 'TypeError']);
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  });

  // These pass with the JSON.parse version too: they keep its results for the parser without
  // recursion.
  it.each([
    '{"a": 1, "a": 2}',
    '{"a": 1, "b": [true, false, null], "a": {"c": 3}}',
    '{"__proto__": {"x": 1}, "constructor": 2, "toString": "s"}',
    ' \t\n\r{ "k" : [ 1 , -0 , 0.5e-3 , 1E+2 , 12.340e1 , 9007199254740993 ] } \n',
    String.raw`"\"\\\/\b\f\n\r\t é \u0001 😀 😀 ক"`,
    String.raw`["\ud800", "a\udc00b"]`,
    '[]',
    '{}',
    '[[], {}, [[{}]], {"": ""}]',
    'true',
    'false',
    'null',
    '-12.5',
    '"x"',
    '{"€": {"😀": [0, -1, 1e-7]}}',
  ])('TC-R1-03-52 parseLossless reads %s as JSON.parse does', (text) => {
    const parsed = parseLossless(text);
    expect(parsed).toEqual(reference(text));
    // The same keys in the same order (the last of duplicate keys wins, in the first place).
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(reference(text)));
    if (typeof parsed === 'object' && parsed !== null && !(parsed instanceof JsonNumber)) {
      expect(Object.getPrototypeOf(parsed)).toBe(
        Array.isArray(parsed) ? Array.prototype : Object.prototype,
      );
    }
  });

  it('TC-R1-03-52 parseLossless refuses each text that JSON.parse refuses, with a SyntaxError', () => {
    const bad = [
      '',
      ' ',
      '{',
      '}',
      '[1,]',
      '[,1]',
      '{"a":1,}',
      '{,}',
      '01',
      '-01',
      '1.',
      '.5',
      '+1',
      '-',
      '1e',
      '1e+',
      'tru',
      'nul',
      'True',
      '"abc',
      String.raw`"\x"`,
      String.raw`"\u12G4"`,
      String.raw`"\u12"`,
      '"a\nb"',
      '"a\u0000b"',
      "'a'",
      '{a:1}',
      '{"a" 1}',
      '{"a":}',
      '[1 2]',
      '1 2',
      'NaN',
      'Infinity',
      '[1]]',
      '{"a":1}}',
      ' 1',
      ' 1',
      '[1]x',
      '{"a":1 "b":2}',
    ];
    for (const text of bad) {
      expect(() => {
        JSON.parse(text);
      }, JSON.stringify(text)).toThrow(SyntaxError);
      expect(() => parseLossless(text), JSON.stringify(text)).toThrow(SyntaxError);
    }
  });

  it('TC-R1-03-52 a lone surrogate is read, and refused when it is written', () => {
    expect(parseLossless(String.raw`"\ud800"`)).toBe('\ud800');
    expect(() => canonicalJson(parseLossless(String.raw`{"k": "\udfff"}`))).toThrow(TypeError);
  });
});
