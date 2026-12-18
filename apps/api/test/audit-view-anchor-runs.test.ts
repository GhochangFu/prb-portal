// R1-65: the chain status of the audit log view shows the last anchor time of each chain from the
// run rows of the anchor job (audit_anchor_run), its state (not_recorded, recent, stale: more than
// 2 hours) and the status of its newest run row. R1-43: the last check of each chain has
// firstCheckedSeq (first_checked_seq of audit_chain_check). Only audit.read reads them.
import { lastAnchorRunsQuery } from '@prb/audit';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import {
  CENTRAL_DB,
  CHAINS,
  useAuditViewWorld,
  type AuditViewWorld,
  type SeedCheck,
  type SeedRun,
} from './audit-view-world.js';
import { T0, expectError } from './staff-world.js';

const world = useAuditViewWorld();

// The run clocks of the test-case file (UTC).
const R1 = '2026-12-17T04:35:00.000Z';
const R2 = '2026-12-17T05:35:00.000Z';
const R3 = '2026-12-17T06:35:00.000Z';

const KPSI = 'prb_drive_kpsi26';
const WBPC = 'prb_drive_wbpc26';

// The 6 chains of L0 in the order of R1-28.
const L0_CHAINS: readonly [string, string][] = [
  [CENTRAL_DB, 'audit_event'],
  [CENTRAL_DB, 'audit_change'],
  [KPSI, 'audit_event'],
  [KPSI, 'audit_change'],
  [WBPC, 'audit_event'],
  [WBPC, 'audit_change'],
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

// Sets the clock of M to the time.
function clockAt(w: AuditViewWorld, iso: string): void {
  w.at((Date.parse(iso) - T0) / 1000);
}

// The 6 anchored rows of a run of L0 at runAt.
function l0Run(runAt: string): SeedRun[] {
  return L0_CHAINS.map(([databaseName, tableName], index) => ({
    runAt,
    databaseName,
    tableName,
    status: 'anchored',
    lastSeq: index + 1,
  }));
}

async function runCount(w: AuditViewWorld): Promise<number> {
  return w.central(async (c) => {
    const result = await c.query<{ n: number }>(
      'select count(*)::int as n from public.audit_anchor_run',
    );
    return result.rows[0]?.n ?? -1;
  });
}

function chainOf(body: Body, database: string, table: string): Chain | undefined {
  return body.chains.find((chain) => chain.database === database && chain.table === table);
}

describe('the last anchor time in the chain status (R1-65)', () => {
  it('TC-R1-65-19 a later failed run does not hide the last anchor time', async () => {
    const w = world();
    await w.seedRuns([
      { runAt: R1, databaseName: KPSI, tableName: 'audit_change', status: 'anchored', lastSeq: 20 },
    ]);
    await w.seedRuns([
      { runAt: R2, databaseName: KPSI, tableName: 'audit_change', status: 'unavailable' },
    ]);
    await w.seedRuns([
      {
        runAt: R3,
        databaseName: KPSI,
        tableName: 'audit_change',
        status: 'failed',
        errorCode: 'table_failed',
      },
    ]);
    clockAt(w, '2026-12-17T07:00:00.000Z');
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', CHAINS, { cookie });
    expect(res.status).toBe(200);
    const body = res.body as Body;
    expect(chainOf(body, KPSI, 'audit_change')).toStrictEqual({
      database: KPSI,
      driveCode: 'kpsi26',
      table: 'audit_change',
      lastAnchorAt: R1,
      anchorState: 'stale',
      lastRunStatus: 'failed',
      lastCheck: null,
    });
  });

  it('TC-R1-65-20 the answer has the run values in the order of R1-28', async () => {
    const w = world();
    await w.seedRuns([
      ...l0Run(R1),
      { runAt: R1, databaseName: 'prb_drive_wbps26', tableName: 'audit_event', status: 'skipped' },
      {
        runAt: R1,
        databaseName: 'prb_drive_old25',
        tableName: 'audit_event',
        status: 'anchored',
        lastSeq: 9,
      },
    ]);
    clockAt(w, '2026-12-17T05:00:00.000Z');
    const { m, cookie } = await w.signedIn('PA1');
    const before = await w.auditCounts();
    const runs = await runCount(w);
    const res = await m.send('get', CHAINS, { cookie });
    expect(res.status).toBe(200);
    const body = res.body as Body;
    expect(body.anchorSource).toBe('run_table');
    expect(
      body.chains.map((chain) => [
        chain.database,
        chain.table,
        chain.lastAnchorAt,
        chain.anchorState,
        chain.lastRunStatus,
      ]),
    ).toStrictEqual(
      L0_CHAINS.map(([database, table]) => [database, table, R1, 'recent', 'anchored']),
    );
    expect(res.text).not.toContain('prb_drive_wbps26');
    expect(res.text).not.toContain('prb_drive_old25');
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    expect(after.change - before.change).toBe(0);
    expect(await w.auditEvents('audit.chain_status_read')).toHaveLength(1);
    expect(await runCount(w)).toBe(runs);
  });

  it('TC-R1-65-21 a caller without audit.read gets no run value', async () => {
    const w = world();
    await w.seedRuns(l0Run(R1));
    clockAt(w, '2026-12-17T05:00:00.000Z');
    const { m, cookie } = await w.signedIn('PU1');
    const before = await w.auditCounts();
    const denied = await m.send('get', CHAINS, { cookie });
    expectError(denied, 403, 'forbidden');
    expect(denied.text).not.toContain('lastAnchorAt');
    expect(denied.text).not.toContain('lastRunStatus');
    const anonymous = await m.send('get', CHAINS, {});
    expectError(anonymous, 401, 'unauthorized');
    expect(anonymous.text).not.toContain('lastAnchorAt');
    expect(await w.auditCounts()).toEqual(before);
    expect(await w.auditEvents('audit.chain_status_read')).toEqual([]);
  });

  it('TC-R1-65-22 an answer never mixes 2 runs', async () => {
    const w = world();
    await w.seedRuns(l0Run(R1));
    clockAt(w, '2026-12-17T05:40:00.000Z');
    const { m, cookie } = await w.signedIn('SA1');
    const times: string[] = [];
    const send = async (): Promise<void> => {
      const results = await Promise.all(
        Array.from({ length: 25 }, () => m.send('get', CHAINS, { cookie })),
      );
      for (const res of results) {
        expect(res.status).toBe(200);
        const chains = (res.body as Body).chains;
        expect(chains).toHaveLength(6);
        const values = new Set(chains.map((chain) => String(chain.lastAnchorAt)));
        expect(values.size).toBe(1);
        times.push(...values);
      }
    };
    // 1 open transaction with the 6 rows of the run at R2 (as the job writes them).
    await w.central(async (c) => {
      await c.query('begin');
      for (const [index, [database, table]] of L0_CHAINS.entries()) {
        await c.query(
          "insert into public.audit_anchor_run (run_id, run_at, database_name, table_name, status, last_seq) values ('00000000-0000-4000-8000-000000000022', $1::timestamptz, $2, $3, 'anchored', $4)",
          [R2, database, table, index + 10],
        );
      }
      await send();
      await c.query('commit');
    });
    await send();
    expect(times.slice(0, 25).every((time) => time === R1)).toBe(true);
    expect(times.slice(25).every((time) => time === R2)).toBe(true);
    expect(new Set(times)).toStrictEqual(new Set([R1, R2]));
  });

  it('TC-R1-65-23 the read of the run rows uses an index', async () => {
    const w = world();
    // 100,002 rows (16,667 hourly runs × 6 chains back from R1) by 1 statement, with the audit
    // triggers off for that session; then analyze.
    await w.pg.guardOff(CENTRAL_DB, async (c) => {
      await c.query(
        "insert into public.audit_anchor_run (run_id, run_at, database_name, table_name, status, last_seq) select pg_catalog.md5('run-' || g::text)::uuid, $1::timestamptz - g * interval '1 hour', d.database_name, d.table_name, 'anchored', 1000000 - g from pg_catalog.generate_series(0, 16666) g cross join (values ($2, 'audit_event'), ($2, 'audit_change'), ($3, 'audit_event'), ($3, 'audit_change'), ($4, 'audit_event'), ($4, 'audit_change')) as d(database_name, table_name)",
        [R1, CENTRAL_DB, KPSI, WBPC],
      );
      await c.query('analyze public.audit_anchor_run');
    });
    expect(await runCount(w)).toBe(100_002);
    clockAt(w, '2026-12-17T05:00:00.000Z');
    const { m, cookie } = await w.signedIn('SA1');
    const started = performance.now();
    const res = await m.send('get', CHAINS, { cookie });
    expect(performance.now() - started).toBeLessThan(2000);
    expect(res.status).toBe(200);
    for (const chain of (res.body as Body).chains) {
      expect(chain.lastAnchorAt, `${chain.database} ${chain.table}`).toBe(R1);
    }
    const central = w.pg.appDb(CENTRAL_DB, 1);
    const query = lastAnchorRunsQuery(L0_CHAINS.map(([database, table]) => ({ database, table })));
    const plan = await sql<{ 'QUERY PLAN': string }>`explain ${query}`.execute(central);
    const lines = plan.rows.map((row) => row['QUERY PLAN']);
    expect(lines.some((line) => line.includes('Index'))).toBe(true);
    for (const line of lines) expect(line).not.toContain('Seq Scan on audit_anchor_run');
  }, 120_000);
});

describe('the first checked seq in the chain status (R1-43)', () => {
  // The check rows of TC-R1-43-31 (DA is kpsi26/audit_change in the world of the admin group); an
  // older row of DA shows that the value is of the newest row.
  const CHECKS_31: SeedCheck[] = [
    {
      databaseName: CENTRAL_DB,
      tableName: 'audit_event',
      checkedAt: '2026-12-17T04:00:00.000Z',
      status: 'ok',
      checkedRows: 5,
      lastSeq: 5,
      firstCheckedSeq: 1,
    },
    {
      databaseName: KPSI,
      tableName: 'audit_change',
      checkedAt: '2026-12-16T04:00:00.000Z',
      status: 'ok',
      checkedRows: 170,
      lastSeq: 170,
      firstCheckedSeq: 1,
    },
    {
      databaseName: KPSI,
      tableName: 'audit_change',
      checkedAt: '2026-12-17T04:00:00.000Z',
      status: 'ok',
      checkedRows: 81,
      lastSeq: 170,
      firstCheckedSeq: 90,
    },
    {
      databaseName: WBPC,
      tableName: 'audit_event',
      checkedAt: '2026-12-17T04:00:00.000Z',
      status: 'ok',
      checkedRows: 2,
      lastSeq: 2,
      firstCheckedSeq: null,
    },
  ];

  it('TC-R1-43-31 the answer has firstCheckedSeq of the newest check of each chain', async () => {
    const w = world();
    await w.seedChecks(CHECKS_31);
    clockAt(w, '2026-12-17T05:00:00.000Z');
    for (const name of ['SA1', 'PA1'] as const) {
      const { m, cookie } = await w.signedIn(name);
      const before = (await w.auditEvents('audit.chain_status_read')).length;
      const res = await m.send('get', CHAINS, { cookie });
      expect(res.status, name).toBe(200);
      const body = res.body as Body;
      expect(chainOf(body, CENTRAL_DB, 'audit_event')?.lastCheck?.firstCheckedSeq).toBe('1');
      expect(chainOf(body, KPSI, 'audit_change')?.lastCheck?.firstCheckedSeq).toBe('90');
      expect(chainOf(body, WBPC, 'audit_event')?.lastCheck).toHaveProperty('firstCheckedSeq', null);
      expect((await w.auditEvents('audit.chain_status_read')).length - before).toBe(1);
    }
    const { m, cookie } = await w.signedIn('PU1');
    const events = (await w.auditEvents('audit.chain_status_read')).length;
    const denied = await m.send('get', CHAINS, { cookie });
    expectError(denied, 403, 'forbidden');
    expect(denied.text).not.toContain('chains');
    expect(denied.text).not.toContain('firstCheckedSeq');
    expect((await w.auditEvents('audit.chain_status_read')).length).toBe(events);
    expectError(await m.send('get', CHAINS, {}), 401, 'unauthorized');
  });
});
