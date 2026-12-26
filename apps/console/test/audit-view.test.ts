// The pure functions of the audit log pages (R1-28 Task 9): the navigation entry and the export
// control, the IST times, the form validation, the value table, the labels and the messages, and
// the queries of the page and of the admin group.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allows } from '@prb/staff/catalogue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIT_ROLES,
  actorRoleLabel,
  apiQueryField,
  auditApiQuery,
  auditMessage,
  auditPageQuery,
  badFilterErrors,
  badQueryField,
  canExport,
  chainStatusLabel,
  databaseLabel,
  defaultFormRange,
  formatIst,
  istInputToQuery,
  queryToIstInput,
  readAuditPageQuery,
  validateAuditForm,
  valueRows,
  type AuditFormValues,
} from '../lib/audit-view.js';
import { AUDIT_TEXT } from '../lib/messages.js';
import { BUILT_FUNCTIONS, consoleNavigation, type MeLike } from '../lib/navigation.js';

// A spy that calls the real function: the console must use allows() of @prb/staff.
vi.mock('@prb/staff/catalogue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@prb/staff/catalogue')>();
  return { ...real, allows: vi.fn(real.allows) };
});

function grant(code: string, driveCode: string | null): MeLike['permissions'][number] {
  return { code, driveCode, boardCode: null, venueCode: null, revokedAt: null };
}

const SA1: MeLike = { role: 'super_admin', permissions: [] };
const PA1: MeLike = { role: 'prb_admin', permissions: [] };
const PU1: MeLike = { role: 'prb_user', permissions: [grant('helpdesk.search', 'kpsi26')] };
const PU4: MeLike = {
  role: 'prb_user',
  permissions: [grant('duplicate.check', null), grant('helpdesk.search', 'wbpc26')],
};
const FORGED: MeLike = { role: 'prb_user', permissions: [grant('audit.read', null)] };

const EMPTY: AuditFormValues = {
  db: 'central',
  fromIst: '',
  toIst: '',
  actorId: '',
  actorRole: '',
  action: '',
  objectType: '',
  objectId: '',
  source: 'event',
};

describe('the functions of the audit log pages', () => {
  beforeEach(() => {
    vi.mocked(allows).mockClear();
  });

  it('TC-R1-28-63: the navigation and the export control follow the catalogue', () => {
    // R1-26 adds the duplicate check (duplicate.read), R1-68 the held applications (hold.decide).
    // R1-105 adds the contact changes (candidate.contact_change) and, only for a super admin, the
    // review of the requests (candidate.contact_change_review). R1-107 adds the master data (master.read),
    // R1-114 the messages (message.search).
    const all = [
      'dashboard',
      'drives',
      'duplicates',
      'holds',
      'contact-changes',
      'messages',
      'masters',
      'audit',
    ];
    // R1-25 adds the helpdesk search (helpdesk.search: super_admin, and prb_user with a grant),
    // R1-106 the staff accounts (staff.manage: super_admin only), R1-108 the seat matrix (super_admin).
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'seats',
      'helpdesk',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'masters',
      'staff',
      'audit',
    ]);
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toEqual(all);
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU4, BUILT_FUNCTIONS)).toEqual(['helpdesk', 'duplicates']);
    expect(consoleNavigation(FORGED, BUILT_FUNCTIONS)).not.toContain('audit');
    expect(vi.mocked(allows)).toHaveBeenCalled();

    vi.mocked(allows).mockClear();
    expect(canExport(SA1)).toBe(true);
    expect(vi.mocked(allows)).toHaveBeenCalledWith('super_admin', [], 'audit.export', {
      kind: 'all',
    });
    expect(canExport(PA1)).toBe(false);
    expect(canExport(PU1)).toBe(false);
    expect(canExport(PU4)).toBe(false);
    expect(canExport({ role: 'prb_user', permissions: [grant('audit.export', null)] })).toBe(false);
    expect(vi.mocked(allows)).toHaveBeenCalledTimes(5);
  });

  it('TC-R1-28-64: the times of the audit page are IST', () => {
    expect(istInputToQuery('2026-12-08T15:30')).toBe('2026-12-08T15:30:00.000+05:30');
    expect(istInputToQuery('2026-12-08T23:59')).toBe('2026-12-08T23:59:00.000+05:30');
    expect(istInputToQuery('2026-12-31T23:59')).toBe('2026-12-31T23:59:00.000+05:30');
    expect(istInputToQuery('2026-02-30T10:00')).toBeNull();
    expect(istInputToQuery('yesterday')).toBeNull();
    expect(istInputToQuery('')).toBeNull();

    expect(formatIst('2026-12-08T07:00:00.000Z')).toBe('8 Dec 2026, 12:30:00 IST');
    expect(formatIst('2026-12-08T18:29:59.999Z')).toBe('8 Dec 2026, 23:59:59 IST');
    expect(formatIst('2026-12-08T18:30:00.000Z')).toBe('9 Dec 2026, 00:00:00 IST');

    expect(defaultFormRange(new Date('2026-12-08T10:00:00.000Z'))).toEqual({
      fromIst: '2026-12-07T15:30',
      toIst: '2026-12-08T15:30',
    });
    expect(queryToIstInput('2026-12-08T06:00:00.000Z')).toBe('2026-12-08T11:30');
    expect(queryToIstInput('2026-12-08T11:30:00.000+05:30')).toBe('2026-12-08T11:30');
    expect(queryToIstInput('yesterday')).toBeNull();
  });

  it('TC-R1-28-65: the form validation gives the messages of the notes', () => {
    const messages = (values: Partial<AuditFormValues>): string[] =>
      validateAuditForm({ ...EMPTY, ...values }).map((error) => error.message);
    expect(messages({ fromIst: '2026-12-08T15:30', toIst: '2026-12-08T15:30' })).toEqual([
      'The start time must be before the end time.',
    ]);
    expect(messages({ fromIst: '2026-11-06T15:30', toIst: '2026-12-08T15:30' })).toEqual([
      'The time range can be 31 days or less.',
    ]);
    // Exactly 31 days is allowed.
    expect(messages({ fromIst: '2026-11-07T15:30', toIst: '2026-12-08T15:30' })).toEqual([]);
    expect(messages({ fromIst: '2026-12-08T15:30' })).toEqual([
      'Enter both a start time and an end time, or neither.',
    ]);
    expect(messages({ objectId: 'A-0001' })).toEqual(['Enter an object type with the object ID.']);
    expect(messages({ action: 'a'.repeat(101) })).toEqual([
      'Enter Action of 100 characters or fewer.',
    ]);
    expect(messages({ action: 'a'.repeat(100) })).toEqual([]);
    expect(messages({ objectType: 'x', objectId: 'অ'.repeat(201) })).toEqual([
      'Enter Object ID of 200 characters or fewer.',
    ]);
    // Code points, not UTF-16 units: 200 characters outside the BMP are allowed.
    expect(messages({ objectType: 'x', objectId: '😀'.repeat(200) })).toEqual([]);
    expect(messages({ actorId: 'a'.repeat(101) })).toEqual([
      'Enter Actor ID of 100 characters or fewer.',
    ]);
    expect(messages({ objectType: 'a'.repeat(65) })).toEqual([
      'Enter Object type of 64 characters or fewer.',
    ]);
    expect(messages({})).toEqual([]);
    // Each error names a field of the form.
    expect(validateAuditForm({ ...EMPTY, objectId: 'A-0001' })[0]?.field).toBe('objectType');

    // The functions are pure: the file imports no server module, so no error makes a call to M.
    const source = readFileSync(
      fileURLToPath(new URL('../lib/audit-view.ts', import.meta.url)),
      'utf8',
    );
    const imports = source.split('\n').filter((line) => /^\s*import\b|from '/.test(line));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) {
      expect(line).not.toMatch(/\.server|admin-api|next\/|process\.env/);
    }
  });

  it('TC-R1-28-66: the value table shows the old and the new value of each field', () => {
    const rows = (oldJson: string | null, newJson: string | null): unknown[] =>
      valueRows(oldJson, newJson).map((row) => [row.field, row.oldText, row.newText, row.changed]);
    for (const [a, b] of [
      ['{"role":"prb_user","status":"active"}', '{"role":"prb_admin","status":"active"}'],
      ['{"role": "prb_user", "status": "active"}', '{"role": "prb_admin", "status": "active"}'],
    ] as const) {
      expect(rows(a, b)).toEqual([
        ['role', 'prb_user', 'prb_admin', true],
        ['status', 'active', 'active', false],
      ]);
    }
    expect(rows(null, '{"step":2}')).toEqual([['step', 'None', '2', true]]);
    expect(rows(null, '{"step": 2}')).toEqual([['step', 'None', '2', true]]);
    expect(rows('{"aadhaar":null}', '{"aadhaar":{"redacted":true,"changed":true}}')).toEqual([
      ['aadhaar', 'None', 'Redacted (changed)', true],
    ]);
    expect(rows('{"aadhaar": null}', '{"aadhaar": {"changed": true, "redacted": true}}')).toEqual([
      ['aadhaar', 'None', 'Redacted (changed)', true],
    ]);
    expect(rows('{"aadhaar":{"redacted":true,"changed":false}}', null)).toEqual([
      ['aadhaar', 'Redacted', 'None', true],
    ]);
    expect(rows('[1,2]', '"x"')).toEqual([['Value', '[1,2]', '"x"', true]]);
    expect(rows('[1, 2]', '"x"')).toEqual([['Value', '[1,2]', '"x"', true]]);
    expect(rows('{"b":1}', '{"a":{"c":"=1"}}')).toEqual([
      ['a', 'None', '{"c":"=1"}', true],
      ['b', '1', 'None', true],
    ]);
    expect(rows('{"b": 1}', '{"a": {"c": "=1"}}')).toEqual([
      ['a', 'None', '{"c":"=1"}', true],
      ['b', '1', 'None', true],
    ]);
    expect(rows(null, null)).toEqual([]);
    // Each digit of a number stays.
    expect(rows(null, '{"n": 9007199254740993}')).toEqual([
      ['n', 'None', '9007199254740993', true],
    ]);
    for (const row of valueRows('{"b":1}', '{"a":{"c":"=1"},"t":true}')) {
      expect(typeof row.oldText).toBe('string');
      expect(typeof row.newText).toBe('string');
    }
    // Bengali text gets the language.
    const [bn] = valueRows(null, '{"name":"শেখ রহমান"}');
    expect(bn).toMatchObject({ field: 'name', newText: 'শেখ রহমান', newLang: 'bn' });
    expect(bn?.oldLang).toBeUndefined();
  });

  it('TC-R1-28-67: the labels and the messages are words', () => {
    expect(AUDIT_ROLES).toEqual([
      'candidate',
      'prb_user',
      'prb_admin',
      'super_admin',
      'vle_operator',
      'anonymous',
      'system',
    ]);
    expect(
      [
        'candidate',
        'prb_user',
        'prb_admin',
        'super_admin',
        'vle_operator',
        'anonymous',
        'system',
        'x',
      ].map(actorRoleLabel),
    ).toEqual([
      'Candidate',
      'PRB user',
      'PRB admin',
      'Super admin',
      'VLE operator',
      'No login',
      'System',
      'x',
    ]);
    expect(actorRoleLabel(null)).toBe('None');
    expect(['ok', 'broken', 'unavailable', null].map(chainStatusLabel)).toEqual([
      'OK',
      'Broken',
      'Not reachable',
      'No data',
    ]);
    expect(databaseLabel('central')).toBe('Central');
    expect(databaseLabel('kpsi26')).toBe('kpsi26');

    const cases: [number, string, string, { kind: string; text: string }][] = [
      [
        400,
        'bad_request',
        'central',
        { kind: 'text', text: 'The filter is not valid. Check the values and try again.' },
      ],
      [404, 'drive_not_found', 'zz99', { kind: 'heading', text: 'Drive not found' }],
      [404, 'audit_event_not_found', 'central', { kind: 'heading', text: 'Audit event not found' }],
      [
        422,
        'export_too_large',
        'central',
        {
          kind: 'text',
          text: 'The export has more than 1,00,000 rows. Make the time range shorter or add a filter.',
        },
      ],
      [
        503,
        'audit_database_unavailable',
        'kpc26',
        {
          kind: 'text',
          text: 'The database of drive kpc26 is not reachable now. Try again later.',
        },
      ],
      [
        500,
        'internal_error',
        'central',
        { kind: 'text', text: 'The audit log cannot be shown now. Try again later.' },
      ],
      [
        418,
        'zz_zz',
        'central',
        { kind: 'text', text: 'The audit log cannot be shown now. Try again later.' },
      ],
    ];
    for (const [status, code, db, expected] of cases) {
      const message = auditMessage(status, code, db);
      expect(message, code).toEqual(expected);
      for (const word of [
        'bad_request',
        'drive_not_found',
        'audit_event_not_found',
        'export_too_large',
        'audit_database_unavailable',
        'internal_error',
        'zz_zz',
      ]) {
        expect(message.text).not.toContain(word);
      }
    }
  });

  it('R1-28 support: the page query and the API query', () => {
    const values: AuditFormValues = {
      db: 'kpsi26',
      fromIst: '2026-12-08T11:30',
      toIst: '2026-12-08T15:30',
      actorId: '',
      actorRole: 'candidate',
      action: '',
      objectType: 'application',
      objectId: 'A-0001',
      source: 'event',
    };
    const query = auditPageQuery(values);
    expect([...query.entries()]).toEqual([
      ['db', 'kpsi26'],
      ['from', '2026-12-08T11:30:00.000+05:30'],
      ['to', '2026-12-08T15:30:00.000+05:30'],
      ['actorRole', 'candidate'],
      ['objectType', 'application'],
      ['objectId', 'A-0001'],
    ]);
    expect(query.toString()).toContain('from=2026-12-08T11%3A30%3A00.000%2B05%3A30');
    // The default database and the default source are not in the URL.
    expect([
      ...auditPageQuery({
        ...EMPTY,
        fromIst: '2026-12-07T15:30',
        toIst: '2026-12-08T15:30',
      }).keys(),
    ]).toEqual(['from', 'to']);
    expect([
      ...auditPageQuery({ ...EMPTY, source: 'change' }, { limit: '3', cursor: 'abc' }).entries(),
    ]).toEqual([
      ['source', 'change'],
      ['limit', '3'],
      ['cursor', 'abc'],
    ]);

    const read = readAuditPageQuery(
      new URLSearchParams(
        'db=kpsi26&from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30&actorRole=candidate&objectType=application&objectId=A-0001&limit=3&zz=1',
      ),
    );
    expect(read).toEqual({
      values,
      from: '2026-12-08T11:30:00.000+05:30',
      to: '2026-12-08T15:30:00.000+05:30',
      limit: '3',
      cursor: null,
    });
    expect(readAuditPageQuery(new URLSearchParams(''))).toEqual({
      values: EMPTY,
      from: null,
      to: null,
      limit: null,
      cursor: null,
    });
    for (const bad of [
      'from=yesterday&to=2026-12-08T15:30:00.000%2B05:30',
      'actorRole=boss',
      'db=kpsi26;drop',
      'source=other',
      'limit=0',
      'limit=abc',
      'cursor=%3Cx%3E',
      'db=kpsi26&db=wbpc26',
    ]) {
      expect(readAuditPageQuery(new URLSearchParams(bad)), bad).toBeNull();
    }

    expect(read === null ? null : [...auditApiQuery(read).entries()]).toEqual([
      ['db', 'kpsi26'],
      ['from', '2026-12-08T11:30:00.000+05:30'],
      ['to', '2026-12-08T15:30:00.000+05:30'],
      ['actorRole', 'candidate'],
      ['objectType', 'application'],
      ['objectId', 'A-0001'],
      ['limit', '3'],
    ]);
    const change = readAuditPageQuery(
      new URLSearchParams(
        'source=change&action=UPDATE&objectType=application&objectId=A-0001&cursor=abc.0123456789abcdef',
      ),
    );
    expect(change === null ? null : [...auditApiQuery(change).entries()]).toEqual([
      ['source', 'change'],
      ['operation', 'UPDATE'],
      ['tableName', 'application'],
      ['rowId', 'A-0001'],
      ['cursor', 'abc.0123456789abcdef'],
    ]);
  });

  it('TC-R1-28-74 review fix 3: the error of a bad filter names the bad field when it is known', () => {
    const TO = 'to=2026-12-08T15:30:00.000%2B05:30';
    const cases: [string, string | null][] = [
      [`from=yesterday&${TO}`, 'fromIst'],
      ['from=2026-12-08T11:30:00.000%2B05:30&to=later', 'toIst'],
      ['actorRole=boss', 'actorRole'],
      ['db=kpsi26;drop', 'db'],
      ['source=other', 'source'],
      // The first bad key in the order of the form.
      ['actorRole=boss&from=yesterday', 'fromIst'],
      // No field of the form: no field is named.
      ['limit=0', null],
      ['limit=abc', null],
      ['cursor=%3Cx%3E', null],
      ['db=kpsi26&db=wbpc26', null],
      // A valid query has no bad field.
      [`from=2026-12-08T11:30:00.000%2B05:30&${TO}`, null],
    ];
    for (const [query, expected] of cases) {
      expect(badQueryField(new URLSearchParams(query)), query).toBe(expected);
    }

    // The parameter that a 400 of the admin group names, as a field of the form (D12).
    const api: [string | undefined, string | null][] = [
      ['db', 'db'],
      ['from', 'fromIst'],
      ['to', 'toIst'],
      ['actorId', 'actorId'],
      ['actorRole', 'actorRole'],
      ['action', 'action'],
      ['objectType', 'objectType'],
      ['objectId', 'objectId'],
      ['operation', 'action'],
      ['tableName', 'objectType'],
      ['rowId', 'objectId'],
      ['source', 'source'],
      ['limit', null],
      ['cursor', null],
      ['zz', null],
      ['__proto__', null],
      [undefined, null],
    ];
    for (const [name, expected] of api) expect(apiQueryField(name), String(name)).toBe(expected);

    // A known field: the summary links to it and the field shows the message. None: 1 general
    // message and no field is marked.
    const bad = { field: 'fromIst', message: AUDIT_TEXT.badFilter };
    expect(badFilterErrors('fromIst')).toEqual({ summary: [bad], form: [bad] });
    expect(badFilterErrors(null)).toEqual({
      summary: [{ field: 'db', message: AUDIT_TEXT.badFilter }],
      form: [],
    });
  });

  it('TC-R1-28-67 review fix 11: the count of the list names the database changes for source change', () => {
    expect(AUDIT_TEXT.shown(1, 'event')).toBe('1 event shown.');
    expect(AUDIT_TEXT.shown(0, 'event')).toBe('0 events shown.');
    expect(AUDIT_TEXT.shown(3, 'event')).toBe('3 events shown.');
    expect(AUDIT_TEXT.shown(1, 'change')).toBe('1 database change shown.');
    expect(AUDIT_TEXT.shown(0, 'change')).toBe('0 database changes shown.');
    expect(AUDIT_TEXT.shown(3, 'change')).toBe('3 database changes shown.');
  });
});
