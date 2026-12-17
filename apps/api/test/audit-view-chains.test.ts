// The chain status of the audit log view (R1-28, design §14 points 3 and 4, lead decision Q2): the
// last check of each audit chain from audit_chain_check. The admin group reads no write-once store.
// R1-65: the last anchor time comes from audit_anchor_run; with no run row it is 'not_recorded'.
// The route only reads: no check row, no job.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CHAINS,
  EVENTS,
  SEQUENCE_FLOOR,
  useAuditViewWorld,
  type AuditViewWorld,
  type SeedCheck,
} from './audit-view-world.js';
import { IPB, expectError, records, type Row } from './staff-world.js';

const world = useAuditViewWorld();

const SOURCE = fileURLToPath(new URL('../src/audit-view/', import.meta.url));

// The rows of TC-R1-28-58 (T0 − 110 min and T0 − 50 min).
const CHECKS_58: SeedCheck[] = [
  {
    databaseName: 'prb_central',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T08:10:00.000Z',
    status: 'ok',
    checkedRows: 500,
    lastSeq: 500,
  },
  {
    databaseName: 'prb_central',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'ok',
    checkedRows: 510,
    lastSeq: 510,
  },
  {
    databaseName: 'prb_drive_kpsi26',
    tableName: 'audit_change',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'broken',
    reason: 'prev_hash_mismatch',
    firstBrokenSeq: 42,
  },
  {
    databaseName: 'prb_drive_wbpc26',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'unavailable',
  },
];

const CHAIN_ORDER = [
  [null, 'audit_event'],
  [null, 'audit_change'],
  ['kpsi26', 'audit_event'],
  ['kpsi26', 'audit_change'],
  ['wbpc26', 'audit_event'],
  ['wbpc26', 'audit_change'],
];

interface Chain {
  database: string;
  driveCode: string | null;
  table: string;
  lastAnchorAt: unknown;
  anchorState: unknown;
  lastRunStatus: unknown;
  lastCheck: Record<string, unknown> | null;
}

interface Body {
  anchorSource: unknown;
  chains: Chain[];
}

function chainOf(body: Body, driveCode: string | null, table: string): Chain | undefined {
  return body.chains.find((chain) => chain.driveCode === driveCode && chain.table === table);
}

// The checks of TC-R1-28-58 in the answer.
function expectChecks58(body: Body): void {
  expect(body.anchorSource).toBe('run_table');
  expect(chainOf(body, null, 'audit_event')?.lastCheck).toStrictEqual({
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'ok',
    reason: null,
    checkedRows: '510',
    lastSeq: '510',
    firstBrokenSeq: null,
    firstCheckedSeq: null,
  });
  expect(chainOf(body, 'kpsi26', 'audit_change')?.lastCheck).toMatchObject({
    status: 'broken',
    reason: 'prev_hash_mismatch',
    firstBrokenSeq: '42',
  });
  expect(chainOf(body, 'wbpc26', 'audit_event')?.lastCheck).toMatchObject({
    status: 'unavailable',
  });
  for (const [driveCode, table] of [
    [null, 'audit_change'],
    ['kpsi26', 'audit_event'],
    ['wbpc26', 'audit_change'],
  ] as const) {
    expect(chainOf(body, driveCode, table)?.lastCheck, `${String(driveCode)} ${table}`).toBeNull();
  }
  for (const chain of body.chains) {
    expect(chain.lastAnchorAt).toBeNull();
    expect(chain.anchorState).toBe('not_recorded');
    expect(chain.lastRunStatus).toBeNull();
  }
}

async function checkRows(w: AuditViewWorld): Promise<Row[]> {
  return w.central(
    async (c) => (await c.query<Row>('select * from public.audit_chain_check order by id')).rows,
  );
}

async function queueKeys(w: AuditViewWorld): Promise<string[]> {
  return [
    ...(await w.keys('bull:audit-chain-check:*')),
    ...(await w.keys('bull:audit-anchor:*')),
    ...(await w.keys('*audit-chain-check*')),
    ...(await w.keys('*audit-anchor*')),
  ];
}

describe('the chain status of the audit log', () => {
  it('TC-R1-28-57: the chain status with no check row', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', CHAINS, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Body;
    expect(body.anchorSource).toBe('run_table');
    expect(body.chains.map((chain) => [chain.driveCode, chain.table])).toEqual(CHAIN_ORDER);
    expect(body.chains[0]?.database).toBe('prb_central');
    expect(body.chains[1]?.database).toBe('prb_central');
    for (const chain of body.chains) {
      expect(chain.lastAnchorAt).toBeNull();
      expect(chain.anchorState).toBe('not_recorded');
      expect(chain.lastRunStatus).toBeNull();
      expect(chain.lastCheck).toBeNull();
    }
  });

  it('TC-R1-28-58: the last check of each chain', async () => {
    const w = world();
    await w.seedChecks(CHECKS_58);
    const { m, cookie } = await w.signedIn('PA1');
    const res = await m.send('get', CHAINS, { cookie });
    expect(res.status).toBe(200);
    const body = res.body as Body;
    expect(body.chains.map((chain) => [chain.driveCode, chain.table])).toEqual(CHAIN_ORDER);
    expectChecks58(body);
  });

  it('TC-R1-28-58 (review fix 12): a bigint above 2^53 keeps each digit in the answer', async () => {
    const w = world();
    await w.seedChecks([
      {
        databaseName: 'prb_central',
        tableName: 'audit_event',
        checkedAt: '2026-12-08T09:10:00.000Z',
        status: 'broken',
        reason: 'prev_hash_mismatch',
        checkedRows: '9007199254740993',
        lastSeq: '9223372036854775807',
        firstBrokenSeq: '9007199254740995',
      },
    ]);
    const { m, cookie } = await w.signedIn('PA1');
    const res = await m.send('get', CHAINS, { cookie });
    expect(res.status).toBe(200);
    expect(res.text).toContain('"checkedRows":"9007199254740993"');
    expect(res.text).toContain('"lastSeq":"9223372036854775807"');
    expect(res.text).toContain('"firstBrokenSeq":"9007199254740995"');
  });

  it('TC-R1-28-59: a check of a database that is not in the registry is the last entry', async () => {
    const w = world();
    await w.seedChecks([
      {
        databaseName: 'prb_drive_old25',
        tableName: 'audit_event',
        checkedAt: '2026-12-08T09:10:00.000Z',
        status: 'broken',
        reason: 'anchor_orphan',
      },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', CHAINS, { cookie });
    expect(res.status).toBe(200);
    const body = res.body as Body;
    expect(body.anchorSource).toBe('run_table');
    expect(body.chains).toHaveLength(7);
    expect(body.chains[6]).toMatchObject({
      database: 'prb_drive_old25',
      driveCode: null,
      table: 'audit_event',
      lastAnchorAt: null,
      anchorState: 'not_recorded',
      lastRunStatus: null,
      lastCheck: { status: 'broken', reason: 'anchor_orphan' },
    });
  });

  it('TC-R1-28-61: the chain status needs no write-once store', async () => {
    const names = [
      'AUDIT_S3_ENDPOINT',
      'AUDIT_S3_BUCKET',
      'AUDIT_S3_REGION',
      'AUDIT_S3_ACCESS_KEY_ID',
      'AUDIT_S3_SECRET_ACCESS_KEY',
    ];
    const saved = new Map(names.map((name) => [name, process.env[name]]));
    try {
      process.env.AUDIT_S3_ENDPOINT = 'http://127.0.0.1:1';
      process.env.AUDIT_S3_BUCKET = 'prb-audit-test';
      process.env.AUDIT_S3_REGION = 'ap-south-1';
      process.env.AUDIT_S3_ACCESS_KEY_ID = 'synthetic-key-id';
      process.env.AUDIT_S3_SECRET_ACCESS_KEY = 'synthetic-key-value';
      const w = world();
      // The settings also go into the settings of M (the world does not read process.env).
      w.configure(Object.fromEntries(names.map((name) => [name, process.env[name] ?? ''])));
      await w.seedChecks(CHECKS_58);
      const { m, cookie } = await w.signedIn('SA1');
      const started = performance.now();
      const res = await m.send('get', CHAINS, { cookie });
      expect(performance.now() - started).toBeLessThan(10_000);
      expect(res.status).toBe(200);
      expectChecks58(res.body as Body);
      expect(records(m).filter((line) => Number(line.level) >= 50)).toEqual([]);
    } finally {
      for (const [name, value] of saved) {
        if (value === undefined) Reflect.deleteProperty(process.env, name);
        else process.env[name] = value;
      }
    }
    const files = readdirSync(SOURCE).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(1);
    for (const file of files) {
      const text = readFileSync(join(SOURCE, file), 'utf8');
      for (const word of [
        'createS3AuditStore',
        'readAnchors',
        'loadAuditJobsConfig',
        'AUDIT_S3_',
      ]) {
        expect(text, `${file}: ${word}`).not.toContain(word);
      }
    }
  });

  it('TC-R1-28-62: the chain status is read only', async () => {
    const w = world();
    await w.seedChecks(CHECKS_58);
    const { m, cookie } = await w.signedIn('SA1');
    const rows = await checkRows(w);
    const keys = await queueKeys(w);
    for (let i = 0; i < 3; i += 1) {
      expect((await m.send('get', CHAINS, { cookie })).status).toBe(200);
    }
    expect(await checkRows(w)).toStrictEqual(rows);
    expect(await queueKeys(w)).toEqual(keys);
    expect(await w.auditEvents('audit.chain_status_read')).toHaveLength(3);
  });

  it('TC-R1-28-41: the detail read and the chain status read each write 1 event', async () => {
    const w = world();
    await w.seedAE();
    await w.seedAD();
    const { m, cookie, seeded } = await w.signedIn('PA1');
    const before = await w.auditCounts();
    expect((await m.send('get', `${EVENTS}/1?db=kpsi26`, { cookie, ip: IPB })).status).toBe(200);
    expect((await m.send('get', CHAINS, { cookie, ip: IPB })).status).toBe(200);
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(2);
    expect(after.change - before.change).toBe(0);
    const events = (await w.auditEvents()).filter(
      (row) => Number(row.id) >= SEQUENCE_FLOOR && String(row.action).startsWith('audit.'),
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      action: 'audit.event_read',
      object_type: 'audit_event',
      object_id: 'kpsi26:1',
      new_value: null,
      actor_id: seeded.account.id,
      actor_role: 'prb_admin',
      ip: IPB,
    });
    expect(events[1]).toMatchObject({
      action: 'audit.chain_status_read',
      object_type: 'audit_chain',
      object_id: null,
    });
  });

  it('R1-28 support: a query parameter on the chain route gives 400', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    expectError(await m.send('get', `${CHAINS}?db=central`, { cookie }), 400, 'bad_request');
    expect(await w.auditEvents('audit.chain_status_read')).toEqual([]);
  });
});
