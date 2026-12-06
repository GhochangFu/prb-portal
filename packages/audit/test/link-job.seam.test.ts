// runAuditLink with a seam (vi.mock) of the databases, for 2 cases that a real server does not
// make on demand: the central database stops answering after the list of the databases was read,
// and an error of close() after an error of the run.
import {
  MIGRATOR,
  driveDb,
  rejection,
  startAuditWorld,
  withAdmin,
  withLogin,
} from '@prb/test-world';
import type { AuditWorld } from '@prb/test-world';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runAuditLink, type AuditLogger } from '../src/index.js';

const seam = vi.hoisted(() => ({ closeError: false, brokenCentralUrl: null as string | null }));

// With seam.brokenCentralUrl, `central` of the databases is a pool to that URL (a closed port):
// list() still reads the real central database, the links of prb_central fail with ECONNREFUSED.
// With seam.closeError, close() closes the pools and then rejects.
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

function recorder(): { logger: AuditLogger; lines: { level: string; fields: object }[] } {
  const lines: { level: string; fields: object }[] = [];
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

describe('runAuditLink (seams)', () => {
  it('TC-R1-03-107 (central) the run throws when the central database stops answering during the run', async () => {
    await world.stateA();
    const url = new URL(world.appUrl);
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());
    seam.brokenCentralUrl = url.toString();
    const log = recorder();
    try {
      const error = await rejection(
        runAuditLink({ centralDatabaseUrl: world.appUrl, logger: log.logger }),
      );
      expect(error).toMatchObject({ code: 'ECONNREFUSED' });
      expect(log.lines).toEqual([]);
    } finally {
      seam.brokenCentralUrl = null;
    }
  });

  it('TC-R1-03-107 (close) an error of close() does not hide the error of the run', async () => {
    await world.stateA();
    // A ready drive whose database has no audit_link function: the link fails with 42883.
    await withLogin(world, MIGRATOR, 'prb_central', async (client) => {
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
      const error = await rejection(
        runAuditLink({ centralDatabaseUrl: world.appUrl, logger: recorder().logger }),
      );
      expect(error).toMatchObject({ code: '42883' });
    } finally {
      seam.closeError = false;
    }
  });
});
