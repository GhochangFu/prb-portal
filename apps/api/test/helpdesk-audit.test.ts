// The audit of the helpdesk (R1-25, design §14 point 1): each file link writes 1 central event
// with the drive, the slot and the file ID (never a key or a link); a refused or failed request
// writes no event; with no audit write there is no answer; no audit row has a candidate value.
import { driveDb, withAdmin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import {
  CANDIDATES,
  FLOW_FILES,
  FLOW_SEARCHES,
  G,
  HELPDESK_DRIVES,
  L,
  S,
  call,
  flowOf,
  linkPath,
  useHelpdeskWorld,
  type HelpdeskWorld,
} from './helpdesk-world.js';
import { expectNotInText } from './helpers.js';
import { IPA, expectActor, expectError } from './staff-world.js';

const world = useHelpdeskWorld();

// "No candidate value" of the test-case file, and the values of TC-R1-25-57.
const CANDIDATE_VALUES = [
  '9876543210',
  '98765 43210',
  'ananya.mondal@example.com',
  'ananya mondal',
  'রহিম শেখ',
  '2003-08-14',
  '14-08-2003',
  'KS26000001',
  'WBPRB26R0000001',
  '234567890124',
  '"0124"',
  'files/',
  'X-Amz-',
  '9830000002',
  'RAHIM',
  '1998-05-02',
  '@example.com',
];

// The base64 and hex texts of 3 parts of 16 bytes of each file.
function byteTexts(files: readonly Uint8Array[]): string[] {
  const texts: string[] = [];
  for (const file of files) {
    for (const at of [0, Math.floor(file.length / 2), Math.max(0, file.length - 16)]) {
      const part = Buffer.from(file.subarray(at, at + 16));
      if (part.length === 16) texts.push(part.toString('base64'), part.toString('hex'));
    }
  }
  return texts;
}

// The text of each new row of audit_event and audit_change of the databases, after the ids.
async function auditTexts(
  w: HelpdeskWorld,
  after: Record<string, { event: number; change: number }>,
): Promise<string[]> {
  const texts: string[] = [];
  for (const database of Object.keys(after)) {
    const mark = after[database] ?? { event: 0, change: 0 };
    await withAdmin(w.pg, database, async (c) => {
      const events = await c.query<{ text: string }>(
        'select row_to_json(e)::text as text from audit_event e where id > $1 order by id',
        [mark.event],
      );
      const changes = await c.query<{ text: string }>(
        'select row_to_json(c)::text as text from audit_change c where id > $1 order by id',
        [mark.change],
      );
      texts.push(...events.rows.map((row) => row.text), ...changes.rows.map((row) => row.text));
    });
  }
  return texts;
}

// The highest ids of audit_event and audit_change of each database.
async function marks(w: HelpdeskWorld): Promise<Record<string, { event: number; change: number }>> {
  const result: Record<string, { event: number; change: number }> = {};
  for (const database of ['prb_central', ...HELPDESK_DRIVES.map((code) => driveDb(code))]) {
    result[database] = await withAdmin(w.pg, database, async (c) => {
      const row = await c.query<{ event: string; change: string }>(
        'select coalesce((select max(id) from audit_event), 0)::text as event, coalesce((select max(id) from audit_change), 0)::text as change',
      );
      return { event: Number(row.rows[0]?.event ?? 0), change: Number(row.rows[0]?.change ?? 0) };
    });
  }
  return result;
}

describe('the audit of the helpdesk', () => {
  it('TC-R1-25-53 a link writes 1 central event with the drive, the slot and the file ID', async () => {
    const w = world();
    const ids = await w.hw();
    const files = await w.files(ids);
    const { m, seeded, cookie } = await w.signedIn('PU1');
    const before = await w.counts();
    const res = await L(m, cookie, ids.H1, 'kpsi26', 'document.madhyamik_admit');
    expect(res.status, res.text).toBe(200);
    const events = await w.helpdeskEvents();
    expect(events).toHaveLength(1);
    const row = events[0] ?? {};
    expect(row).toMatchObject({
      action: 'helpdesk.file_link_issued',
      object_type: 'candidate',
      object_id: ids.H1,
      old_value: null,
    });
    expect(row.new_value).toStrictEqual({
      driveCode: 'kpsi26',
      slot: 'document.madhyamik_admit',
      fileId: files.FD.id,
    });
    expectActor(row, seeded.account, IPA, res);
    const text = JSON.stringify(row);
    for (const word of ['files/', 'X-Amz-', 'http', files.FD.objectKey]) {
      expect(text).not.toContain(word);
    }
    const after = await w.counts();
    expect(after['prb_central.audit_event']).toBe((before['prb_central.audit_event'] ?? 0) + 1);
    expect(after['prb_central.audit_change']).toBe(before['prb_central.audit_change']);
    expect(after['kpsi26.audit_event']).toBe(before['kpsi26.audit_event']);
    expect(after['wbpc26.audit_event']).toBe(before['wbpc26.audit_event']);
  });

  it('TC-R1-25-54 a refused or failed request writes no audit event', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    await w.closedDrive(ids);
    const sa1 = await w.signedIn('SA1');
    const m = sa1.m;
    const pu4 = await w.signedIn('PU4', m);
    const pu7 = await w.signedIn('PU7', m);
    const pa2 = await w.signedIn('PA2', m);
    const before = await w.counts();
    const random = '11111111-1111-4111-8111-111111111111';
    const answers = [
      // TC-R1-25-15, -16, -17, -19 (PU7: its grant is revoked).
      ...[undefined, pu4.cookie, pu7.cookie, pa2.cookie].flatMap((cookie) => [
        () => S(m, cookie, { kind: 'mobile', value: '9876543210' }),
        () => G(m, cookie, ids.H1),
        () => L(m, cookie, ids.H1, 'kpsi26', 'photo'),
      ]),
      // TC-R1-25-22 (400, 404), -24, -29 and -33 (400, 413).
      () => G(m, sa1.cookie, 'abc'),
      () => G(m, sa1.cookie, '00000000-0000-0000-0000-000000000000'),
      () => G(m, sa1.cookie, random),
      () => G(m, sa1.cookie, ids.H1, '?fields=all'),
      () => S(m, sa1.cookie, { kind: 'application_no', value: 'KS2600001' }),
      () => S(m, sa1.cookie, { kind: 'name_dob', value: 'ANANYA MONDAL' }),
      () => S(m, sa1.cookie, { kind: 'aadhaar', value: '234567890124' }),
      () => S(m, sa1.cookie, { kind: 'mobile', value: '9876543210', extra: 'x' }),
      () => S(m, sa1.cookie, { kind: 'mobile', value: 'x'.repeat(2000) }),
      // TC-R1-25-35.
      () => call(m, 'put', `${CANDIDATES}/${ids.H1}`, { cookie: sa1.cookie, body: { name: 'X' } }),
      () => call(m, 'post', linkPath(ids.H1, 'kpsi26', 'photo'), { cookie: sa1.cookie }),
      // TC-R1-25-47 and -50.
      () => L(m, sa1.cookie, ids.H6, 'kpsi26', 'photo'),
      () => L(m, sa1.cookie, ids.H1, 'wbpc26', 'photo'),
      () => L(m, sa1.cookie, ids.H1, 'kpsi26', 'video'),
      () => L(m, sa1.cookie, ids.H1, 'kpsi26', 'document.Caste'),
      () => L(m, sa1.cookie, ids.H1, 'wbps26', 'photo'),
      () => L(m, sa1.cookie, ids.H1, 'zz99', 'photo'),
      () => L(m, sa1.cookie, ids.H1, 'KPSI26', 'photo'),
      () => L(m, sa1.cookie, 'abc', 'kpsi26', 'photo'),
      () => L(m, sa1.cookie, random, 'kpsi26', 'photo'),
      () => L(m, sa1.cookie, ids.H2, 'kpc26', 'photo'),
    ];
    for (const [index, send] of answers.entries()) {
      const res = await send();
      expect(res.status, `request ${String(index)}: ${res.text}`).toBeGreaterThanOrEqual(400);
    }
    expect(await w.counts()).toStrictEqual(before);
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-55 with no audit write: 500 with no detail, no item, no profile value, no url', async () => {
    const w = world();
    const ids = await w.hw();
    await w.profiles(ids);
    const files = await w.files(ids);
    const { m, cookie } = await w.signedIn('SA1');
    await w.central((c) => c.query('revoke insert on public.audit_event from prb_app'));
    let answers;
    try {
      answers = [
        await S(m, cookie, { kind: 'mobile', value: '9876543210' }),
        await G(m, cookie, ids.H1),
        await L(m, cookie, ids.H1, 'kpsi26', 'photo'),
      ];
    } finally {
      await w.central((c) => c.query('grant insert on public.audit_event to prb_app'));
    }
    for (const res of answers) {
      expectError(res, 500, 'internal_error');
      for (const word of [
        'ANANYA',
        '0124',
        'url',
        'X-Amz-',
        'audit_event',
        'permission denied',
        'insert',
        'select',
      ]) {
        expectNotInText(res.text, word);
      }
    }
    const lines = m.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    for (const res of answers) {
      const requestId = res.headers['x-request-id'] as string;
      const errors = lines.filter(
        (line) => line.event === 'helpdesk_error' && line.requestId === requestId,
      );
      expect(errors, requestId).toHaveLength(1);
      expect(typeof errors[0]?.errorName).toBe('string');
    }
    // The path of the link route has the text files/; the keys of the files are checked instead.
    const logSecrets = [
      ...CANDIDATE_VALUES.filter((value) => value !== 'files/'),
      ...Object.values(files).map((file) => file.objectKey),
    ];
    for (const text of m.logs.lines) {
      for (const value of logSecrets) expect(text, value).not.toContain(value);
    }
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-57 after the flow of TC-R1-25-34, no audit row has a candidate value', async () => {
    const w = world();
    const ids = await w.hw();
    await w.profiles(ids);
    const files = await w.files(ids);
    const sa1 = await w.signedIn('SA1');
    const m = sa1.m;
    const pu1 = await w.signedIn('PU1', m);
    const pu6 = await w.signedIn('PU6', m);
    const pa1 = await w.signedIn('PA1', m);
    const start = await marks(w);
    // The searches of the 2 values of TC-R1-25-57 that are not in the flow.
    const extra = [
      { kind: 'mobile', value: '9830000002' },
      { kind: 'name_dob', value: 'রহিম শেখ', dateOfBirth: '1998-05-02' },
    ];
    for (const { cookie, files: list } of [
      { cookie: sa1.cookie, files: FLOW_FILES.SA1 },
      { cookie: pu1.cookie, files: FLOW_FILES.PU1 },
      { cookie: pu6.cookie, files: FLOW_FILES.PU6 },
    ]) {
      const answers = await flowOf(m, cookie, ids, list);
      for (const [label, res] of answers) expect([200, 404], label).toContain(res.status);
      for (const body of extra) expect((await S(m, cookie, body)).status).toBe(200);
    }
    for (const [, res] of await flowOf(m, pa1.cookie, ids, FLOW_FILES.SA1)) {
      expect(res.status).toBe(403);
    }
    const texts = await auditTexts(w, start);
    // SA1: 7 searches, 6 details, 4 links; PU1: 7, 3, 3; PU6: 7, 2, 1.
    expect(texts).toHaveLength(17 + 13 + 10);
    expect(FLOW_SEARCHES).toHaveLength(5);
    const secrets = [
      ...CANDIDATE_VALUES,
      ...byteTexts([files.FP.bytes, files.FS.bytes, files.FD.bytes]),
    ];
    for (const [index, text] of texts.entries()) {
      for (const value of secrets) {
        expect(text.toLowerCase().includes(value.toLowerCase()), `row ${String(index)}`).toBe(
          false,
        );
      }
    }
  });
});
