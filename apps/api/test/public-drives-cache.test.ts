// The server cache of the public read route (R1-97): 1 load for parallel requests, the window from
// the clock, and the failures. The reads of the versions are counted.
import type * as DriveConfigRead from '@prb/drive-config/read';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eventsOf, expectError, type ApiApp } from './account-world.js';
import { DRIVE_CODES, seedVersion, setClock, useDriveListWorld } from './drive-list-world.js';
import {
  C3,
  END,
  LAST,
  OPEN_C3,
  clearCache,
  driveOf,
  later,
  laterClose,
  pub,
  windowsOf,
  withHungDatabase,
  withoutDriveRights,
} from './public-drives-world.js';

/** The reads of a version since the start of the test. */
const reads = vi.hoisted(() => ({
  count: 0,
  fail: false,
  /** Each read of a version waits for it. */
  hang: null as Promise<void> | null,
}));

vi.mock('@prb/drive-config/read', async (importOriginal) => {
  const original = await importOriginal<typeof DriveConfigRead>();
  return {
    ...original,
    readConfigVersion: async (...args: Parameters<typeof original.readConfigVersion>) => {
      reads.count += 1;
      if (reads.hang !== null) await reads.hang;
      if (reads.fail) return { ok: false as const, code: 'content_hash_mismatch' as const };
      return original.readConfigVersion(...args);
    },
  };
});

const world = useDriveListWorld();

/** The reads of 1 load: 1 for each published drive. */
const LOAD = DRIVE_CODES.length;
const TTL = 60;
const OPEN_ALL = OPEN_C3.map((code) => `open ${code}`);

beforeEach(() => {
  reads.count = 0;
  reads.fail = false;
  reads.hang = null;
  world().configure({ PUBLIC_DRIVES_IP_LIMIT: '1000' });
});

/** 50 requests at the same time. */
function fifty(c: ApiApp) {
  return Promise.all(Array.from({ length: 50 }, () => pub(c)));
}

/** No line of the app has a file content, a SQL or connection text, or an address. */
function expectSafeLog(c: ApiApp): void {
  const text = c.logs.lines.join('\n');
  for (const part of ['Constable', 'formatVersion', 'select ', 'postgres:', '203.0.113']) {
    expect(text, part).not.toContain(part);
  }
}

describe('the cache of the public list', () => {
  it('TC-R1-97-11 the cache: 1 load for parallel requests', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    for (const res of await fifty(c)) {
      expect(res.status).toBe(200);
      expect(windowsOf(res)).toEqual(OPEN_ALL);
    }
    setClock(w, later(C3, TTL - 1));
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    expect(reads.count).toBe(LOAD);
    setClock(w, later(C3, TTL + 1));
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    expect(reads.count).toBe(2 * LOAD);
  });

  it('TC-R1-97-11 (error) with a load error each of the 50 requests ends', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await withoutDriveRights(w, async () => {
      for (const res of await fifty(c)) expectError(res, 500, 'internal_error');
    });
    // A failed load is not kept.
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
  });

  it('TC-R1-97-11 (off) with the setting 0 each request loads the facts', async () => {
    const w = world();
    w.configure({ PUBLIC_DRIVES_CACHE_SECONDS: '0' });
    setClock(w, C3);
    const c = await w.c();
    await pub(c);
    await pub(c);
    expect(reads.count).toBe(2 * LOAD);
  });

  it('TC-R1-97-12 the window comes from the clock, not from the cache', async () => {
    const w = world();
    const filled = '2024-03-29T18:29:30.000Z';
    setClock(w, filled);
    const c = await w.c();
    expect(driveOf(await pub(c), 'kp_cons_2024')?.window).toBe('open');
    await seedVersion(w, { code: 'wbp_cons_2024', version: 2, edit: laterClose });

    setClock(w, LAST);
    expect(driveOf(await pub(c), 'kp_cons_2024')?.window).toBe('open');
    setClock(w, END);
    const end = await pub(c);
    expect(driveOf(end, 'kp_cons_2024')).toBeUndefined();
    // The cache is still valid: the old last date.
    expect(driveOf(end, 'wbp_cons_2024')?.closesAt).toBe('2024-04-05T23:59:59+05:30');
    expect(reads.count).toBe(LOAD);

    setClock(w, later(filled, TTL + 1));
    const after = await pub(c);
    expect(driveOf(after, 'wbp_cons_2024')?.closesAt).toBe('2024-04-12T23:59:59+05:30');
    expect(driveOf(after, 'kp_cons_2024')).toBeUndefined();
  });

  it('TC-R1-97-13 (a) a version with a wrong hash is left out, with 1 line for each load', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await seedVersion(w, { code: 't_badhash', version: 1 });
    // As the superuser: 1 character of the content changes.
    await w.central(async (client) => {
      await client.query(
        'alter table drive_config_version disable trigger drive_config_version_insert_only',
      );
      try {
        await client.query(
          'alter table drive_config_version drop constraint if exists drive_config_version_content_hash_check',
        );
        await client.query(
          "update drive_config_version set content = overlay(content placing 'X' from 3 for 1) where drive_code = 't_badhash'",
        );
      } finally {
        await client.query(
          'alter table drive_config_version enable trigger drive_config_version_insert_only',
        );
      }
    });
    for (const [round, time] of [C3, later(C3, TTL)].entries()) {
      setClock(w, time);
      for (let n = 0; n < 10; n += 1) {
        const res = await pub(c);
        expect(res.status).toBe(200);
        expect(windowsOf(res)).toEqual(OPEN_ALL);
      }
      const lines = eventsOf(c, 'public_drive_unreadable');
      expect(lines).toHaveLength(round + 1);
      expect(lines[round]).toMatchObject({
        level: 40,
        driveCode: 't_badhash',
        version: 1,
        code: 'content_hash_mismatch',
      });
    }
    expectSafeLog(c);
  });

  it('TC-R1-97-13 (f) with no readable version the old facts serve, else 500', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    reads.fail = true;
    setClock(w, later(C3, TTL + 1));
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    await clearCache(c);
    expectError(await pub(c), 500, 'internal_error');
    reads.fail = false;
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    expectSafeLog(c);
  });

  it('TC-R1-97-13 (d) a database that hangs: the old facts serve before the time-out of the portal', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    await withHungDatabase(w, async () => {
      setClock(w, later(C3, TTL + 1));
      const start = performance.now();
      for (const res of await Promise.all([pub(c), pub(c)])) {
        expect(windowsOf(res)).toEqual(OPEN_ALL);
      }
      // The portal stops after 2000 ms.
      expect(performance.now() - start).toBeLessThan(2000);
    });
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
  });

  it('TC-R1-97-13 (e) reads that never end: the next request reads again, with 2 reads at most', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    let release = () => {};
    reads.hang = new Promise((resolve) => {
      release = resolve;
    });
    try {
      const start = performance.now();
      expectError(await pub(c), 500, 'internal_error');
      expect(performance.now() - start).toBeLessThan(8000);
      expect(eventsOf(c, 'public_drives_load_failed')).toMatchObject([
        { level: 50, errorName: 'Error' },
      ]);
      expect(reads.count).toBe(1);
      expectError(await pub(c), 500, 'internal_error');
      expect(reads.count).toBe(2);
      // 2 connections are in use. The other connections stay free for the log-in.
      const third = performance.now();
      expectError(await pub(c), 500, 'internal_error');
      expect(performance.now() - third).toBeLessThan(1000);
      expect(reads.count).toBe(2);
    } finally {
      reads.hang = null;
      release();
    }
    await vi.waitFor(async () => {
      expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    });
  }, 40_000);

  it('TC-R1-97-13 (g) a database that hangs: the read ends and gives its connection back', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await withHungDatabase(w, async (waiting) => {
      // A request starts only when something waits for it.
      const answer = Promise.resolve(pub(c));
      await vi.waitFor(async () => {
        expect(await waiting()).toBe(1);
      });
      expectError(await answer, 500, 'internal_error');
      expect(await waiting()).toBe(0);
    });
    expect(eventsOf(c, 'public_drives_load_failed')).toMatchObject([{ errorCode: '57014' }]);
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    expectSafeLog(c);
  }, 40_000);

  it('TC-R1-97-13 (b) no facts and no database give 500 with no detail, then a correct answer', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await withoutDriveRights(w, async () => {
      for (let n = 0; n < 10; n += 1) {
        const res = await pub(c);
        expectError(res, 500, 'internal_error');
        expect(res.headers['cache-control']).toBe('no-store');
      }
    });
    const lines = eventsOf(c, 'public_drives_load_failed');
    expect(lines).toHaveLength(10);
    expect(lines[0]).toMatchObject({ level: 50, errorName: 'error', errorCode: '42501' });
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    expectSafeLog(c);
  });

  it('TC-R1-97-13 (c) after a failed load the old facts serve for 600 s, with the correct window', async () => {
    const w = world();
    const filled = '2024-03-29T18:25:00.000Z';
    setClock(w, filled);
    const c = await w.c();
    expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
    await withoutDriveRights(w, async () => {
      setClock(w, later(filled, TTL + 1));
      for (let n = 0; n < 10; n += 1) expect(windowsOf(await pub(c))).toEqual(OPEN_ALL);
      // kp_cons_2024 closes while the old facts serve.
      setClock(w, END);
      expect(windowsOf(await pub(c))).toEqual(['open wbp_cons_2024', 'open wbp_si_2024']);
      setClock(w, later(filled, 600));
      expect((await pub(c)).status).toBe(200);
      setClock(w, later(filled, 600.001));
      expectError(await pub(c), 500, 'internal_error');
    });
    expect(windowsOf(await pub(c))).toEqual(['open wbp_cons_2024', 'open wbp_si_2024']);
    expectSafeLog(c);
  });
});
