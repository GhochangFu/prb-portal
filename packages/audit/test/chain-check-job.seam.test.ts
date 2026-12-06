// runAuditChainCheck with seams (vi.mock), for cases that a real server does not make on demand:
// one table of a database does not answer and the other one does; the central database does not
// answer for its own entry or for the write of the results; an error of close() after an error of
// the run.
import { createServer } from 'node:net';
import {
  MIGRATOR,
  driveDb,
  rejection,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  runAuditChainCheck,
  type AuditChainCheckEntry,
  type AuditLogger,
  type AuditTable,
  type ChainCheckOptions,
} from '../src/index.js';
import { CENTRAL, DRIVE_A, resetAuditTables } from './support/audit-reset.js';

const seam = vi.hoisted(() => ({
  // `<database>/<table>` of each check that throws a connection error.
  unavailable: [] as string[],
  // Each other check gives ok with 0 rows, without a database.
  fakeOk: false,
  closeError: false,
  brokenCentralUrl: null as string | null,
}));

vi.mock('../src/chain-check.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/chain-check.js')>();
  return {
    ...original,
    checkAuditChain: async (options: ChainCheckOptions) => {
      if (seam.unavailable.includes(`${options.database}/${options.table}`)) {
        throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      }
      if (seam.fakeOk) {
        return {
          status: 'ok',
          checkedRows: 0,
          lastSeq: null,
          firstBrokenSeq: null,
          oldestUnlinkedId: null,
          reason: null,
          triggerTable: null,
        };
      }
      return original.checkAuditChain(options);
    },
  };
});

// With seam.brokenCentralUrl, `central` of the databases is a pool to that URL (a closed port):
// list() still reads the real central database. With seam.closeError, close() closes the pools and
// then rejects.
vi.mock('../src/databases.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/databases.js')>();
  const connection = await import('../src/connection.js');
  return {
    ...original,
    openAuditDatabases: (url: string) => {
      const databases = original.openAuditDatabases(url);
      const broken =
        seam.brokenCentralUrl === null
          ? undefined
          : connection.openDatabase<unknown>(
              connection.parseConnectionUrl(seam.brokenCentralUrl),
              1,
            );
      return {
        ...databases,
        central: broken ?? databases.central,
        close: async (): Promise<void> => {
          await databases.close();
          await broken?.destroy();
          if (seam.closeError) throw new Error('test close error');
        },
      };
    },
  };
});

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

interface LogLine {
  level: string;
  fields: object;
}

function recorder(): { logger: AuditLogger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  return {
    lines,
    logger: {
      info(fields) {
        lines.push({ level: 'info', fields });
      },
      error(fields) {
        lines.push({ level: 'error', fields });
      },
    },
  };
}

function start(logger: AuditLogger): Promise<{ entries: AuditChainCheckEntry[] }> {
  return runAuditChainCheck({
    centralDatabaseUrl: world.appUrl,
    logger,
    unlinkedMaxAgeMinutes: 60,
  });
}

async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}

async function checkRowCount(): Promise<number> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      'select count(*)::int as n from audit_chain_check',
    );
    return result.rows[0]?.n ?? -1;
  });
}

const EMPTY = {
  firstBrokenSeq: null,
  oldestUnlinkedId: null,
  reason: null,
  triggerTable: null,
};

describe('runAuditChainCheck (seams)', () => {
  it.each([
    ['audit_event', 'audit_change'],
    ['audit_change', 'audit_event'],
  ] as const)(
    'TC-R1-03-64 (per table) %s does not answer: a broken %s of the same database is not hidden',
    async (down: AuditTable, changed: AuditTable) => {
      await world.stateA();
      await resetAuditTables(world);
      await world.guardOff(DRIVE_A, (admin) =>
        changed === 'audit_event'
          ? admin.query("update audit_event set reason = 'changed' where seq = 10")
          : admin.query("update audit_change set reason = 'changed' where seq = 10"),
      );
      seam.unavailable = [`${DRIVE_A}/${down}`];
      const log = recorder();
      let entries: AuditChainCheckEntry[];
      try {
        ({ entries } = await start(log.logger));
      } finally {
        seam.unavailable = [];
      }

      const ofA = entries.filter((entry) => entry.database === DRIVE_A);
      expect(ofA.map((entry) => entry.table)).toEqual(['audit_event', 'audit_change']);
      expect(ofA.find((entry) => entry.table === down)).toEqual({
        database: DRIVE_A,
        table: down,
        status: 'unavailable',
        checkedRows: 0,
        lastSeq: null,
        ...EMPTY,
      });
      expect(ofA.find((entry) => entry.table === changed)).toEqual({
        database: DRIVE_A,
        table: changed,
        status: 'broken',
        checkedRows: 9,
        lastSeq: 9,
        ...EMPTY,
        firstBrokenSeq: 10,
        reason: 'hash_mismatch',
      });
      expect(
        entries.filter((entry) => entry.database !== DRIVE_A).map((entry) => entry.status),
      ).toEqual(['ok', 'ok', 'ok', 'ok']);
      expect(
        log.lines
          .filter((line) => line.level === 'error')
          .map((line) => line.fields)
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      ).toEqual([
        {
          event: 'audit_chain_broken',
          database: DRIVE_A,
          table: changed,
          seq: 10,
          reason: 'hash_mismatch',
        },
        { event: 'audit_database_unavailable', database: DRIVE_A, drive: 'drive_a' },
      ]);
      expect(log.lines.filter((line) => line.level === 'info').map((line) => line.fields)).toEqual([
        { event: 'audit_chain_check_run', ok: 4, broken: 1, unavailable: 1 },
      ]);
      // The unavailable entry has its row too.
      const rows = await withAdmin(world, CENTRAL, async (admin) => {
        const result = await admin.query<{
          table_name: string;
          status: string;
          checked_rows: number;
        }>(
          'select table_name, status, checked_rows::int as checked_rows from audit_chain_check where database_name = $1 order by id',
          [DRIVE_A],
        );
        return result.rows;
      });
      expect(rows).toEqual([
        {
          table_name: 'audit_event',
          status: down === 'audit_event' ? 'unavailable' : 'broken',
          checked_rows: down === 'audit_event' ? 0 : 9,
        },
        {
          table_name: 'audit_change',
          status: down === 'audit_change' ? 'unavailable' : 'broken',
          checked_rows: down === 'audit_change' ? 0 : 9,
        },
      ]);
    },
  );

  it('TC-R1-03-64 (central entry) a central table that does not answer makes the run throw', async () => {
    await world.stateA();
    await resetAuditTables(world);
    seam.unavailable = [`${CENTRAL}/audit_change`];
    const log = recorder();
    try {
      const error = await rejection(start(log.logger));
      expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    } finally {
      seam.unavailable = [];
    }
    expect(log.lines).toEqual([]);
    expect(await checkRowCount()).toBe(0);
  });

  it('TC-R1-03-64 (central write) the run throws when the central database does not answer for the write', async () => {
    await world.stateA();
    await resetAuditTables(world);
    const url = new URL(world.appUrl);
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());
    seam.brokenCentralUrl = url.toString();
    seam.fakeOk = true;
    const log = recorder();
    try {
      const error = await rejection(start(log.logger));
      expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    } finally {
      seam.brokenCentralUrl = null;
      seam.fakeOk = false;
    }
    expect(log.lines.filter((line) => line.level === 'info')).toEqual([]);
    expect(await checkRowCount()).toBe(0);
  });

  it('TC-R1-03-64 (close) an error of close() does not hide the error of the run', async () => {
    await world.stateA();
    // A ready drive whose database has no audit function: the check fails with 42883.
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        ['drive_x', world.host, world.port, driveDb('drive_x'), 'ready'],
      );
    });
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_x owner prb_owner');
      await client.query('grant connect on database prb_drive_drive_x to prb_app');
    });
    seam.closeError = true;
    try {
      const error = await rejection(start(recorder().logger));
      expect(error).toMatchObject({ code: '42883' });
    } finally {
      seam.closeError = false;
    }
  });
});
