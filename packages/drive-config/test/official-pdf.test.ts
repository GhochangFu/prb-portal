// R1-131: the store of the official PDF of an advertisement. Each change runs in withAudit with the
// person who acts, for the prb_admin login; the public read runs for prb_app. A refusal throws in
// the callback, so it writes nothing.
import { randomBytes } from 'node:crypto';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  approveOfficialPdf,
  readOfficialPdfs,
  readPdfUpload,
  removeOfficialPdf,
  settlePdfUpload,
  startPdfUpload,
} from '../src/publish-entry.js';
import type { OfficialPdf, Trx } from '../src/publish-entry.js';
import { listPublicPdfs } from '../src/read-entry.js';
import type { CentralTables } from '../src/tables.js';
import { seedPublishStaff } from '../src/test-support/index.js';
import { record } from './support/record.js';
import { CODE, REPO_DRIVES_ROOT } from './support/trees.js';
import { ADMIN_PASSWORD, startConfigWorld, withClient, type ConfigWorld } from './support/world.js';

const NOW = new Date('2026-12-10T10:00:00.000Z');
const LIMIT = 3;

let world: ConfigWorld;
/** 2 connections: 2 requests at the same time. */
let admin: Kysely<CentralTables>;
let app: Kysely<unknown>;
let sa: string;
let sb: string;

class Refused extends Error {
  constructor(readonly outcome: unknown) {
    super('refused');
  }
}

/** 1 store step in withAudit. A refusal writes nothing. */
async function step<T extends { ok: boolean }>(
  actorId: string,
  fn: (trx: Trx) => Promise<T>,
): Promise<T> {
  try {
    return await withAudit(
      admin,
      { actorId, actorRole: 'super_admin', action: 'test.pdf_step', ip: '192.0.2.7' },
      async (trx) => {
        const result = await fn(trx);
        if (!result.ok) throw new Refused(result);
        return result;
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (error instanceof Refused) return error.outcome as T;
    throw error;
  }
}

function newId(): string {
  return Array.from(randomBytes(26), (n) => 'abcdefghijklmnopqrstuvwxyz234567'[n % 32]).join('');
}

function startIn(trx: Trx, uploadId: string, options: { driveCode?: string; now?: Date } = {}) {
  const { driveCode = CODE, now = NOW } = options;
  return startPdfUpload(trx, {
    driveCode,
    uploadId,
    objectKey: `files/${driveCode}/${uploadId}`,
    sizeBytes: 1234,
    sha256: randomBytes(32).toString('base64'),
    actorId: sa,
    now,
    linksPerHour: LIMIT,
  });
}
const start = (uploadId: string, options: { driveCode?: string; now?: Date } = {}) =>
  step(sa, (trx) => startIn(trx, uploadId, options));

const at = (uploadId: string) => ({ driveCode: CODE, uploadId, now: NOW });
const settle = (uploadId: string, refusalCode: string | null = null) =>
  step(sa, (trx) => settlePdfUpload(trx, { ...at(uploadId), actorId: sa, refusalCode }));
const approve = (uploadId: string, actorId = sb) =>
  step(actorId, (trx) => approveOfficialPdf(trx, { ...at(uploadId), actorId }));
/** `seen`: the state that the person saw. */
const remove = (uploadId: string, seen: 'waiting' | 'public', actorId = sb) =>
  step(actorId, (trx) =>
    removeOfficialPdf(trx, { ...at(uploadId), actorId, seen, reason: 'Wrong' }),
  );

/** A PDF that waits. */
async function waiting(): Promise<string> {
  const id = newId();
  expect(await start(id)).toEqual({ ok: true });
  expect(await settle(id)).toEqual({ ok: true, state: 'waiting', changed: true });
  return id;
}

async function stateOf(uploadId: string): Promise<OfficialPdf['state'] | undefined> {
  return (await readPdfUpload(admin, CODE, uploadId))?.state;
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  const run = await record(world.migratorUrl, REPO_DRIVES_ROOT, CODE, 1);
  expect(run.err).toEqual([]);
  admin = openDatabase<CentralTables>(
    parseConnectionUrl(world.urlFor('prb_admin', ADMIN_PASSWORD, 'prb_central')),
    2,
  );
  app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 1);
  const staff = await seedPublishStaff(app, NOW);
  sa = staff.preparer;
  sb = staff.approver;
});

beforeEach(async () => {
  await withClient(world.admin('prb_central'), async (client) => {
    await client.query('set session_replication_role = replica');
    await client.query('delete from drive_official_pdf');
  });
});

afterAll(async () => {
  await admin.destroy();
  await app.destroy();
  await world.stop();
});

describe('R1-131 the store of the official PDF', () => {
  it('TC-R1-131-07 and TC-R1-131-09 the start: an unknown drive, a bad code, the limit of 1 hour', async () => {
    for (const driveCode of ['no_drive', "x'; --"]) {
      expect(await start(newId(), { driveCode })).toEqual({ ok: false, code: 'drive_not_found' });
    }
    for (let n = 0; n < LIMIT; n += 1) expect(await start(newId())).toEqual({ ok: true });
    expect(await start(newId())).toEqual({
      ok: false,
      code: 'too_many_uploads',
      oldest: NOW,
    });
    const later = new Date(NOW.getTime() + 3_600_000);
    expect(await start(newId(), { now: later })).toEqual({ ok: true });
  });

  it('TC-R1-131-09 the limit of 1 person counts links of 2 drives at the same time', async () => {
    await withClient(world.admin('prb_central'), async (client) => {
      await client.query('set session_replication_role = replica');
      await client.query(
        'insert into drive_database select (jsonb_populate_record(d, \'{"drive_code":"other_2024","database_name":"prb_drive_other_2024"}\'::jsonb)).* from drive_database d where drive_code = \'kp_cons_2024\'',
      );
    });
    try {
      for (let n = 1; n < LIMIT; n += 1) expect(await start(newId())).toEqual({ ok: true });
      let second: ReturnType<typeof start> | undefined;
      const first = await step(sa, async (trx) => {
        const result = await startIn(trx, newId());
        // The second request starts before the commit of the first.
        second = start(newId(), { driveCode: 'other_2024' });
        await Promise.race([second, new Promise((resolve) => setTimeout(resolve, 500))]);
        return result;
      });
      expect(first).toEqual({ ok: true });
      expect(await second).toMatchObject({ ok: false, code: 'too_many_uploads' });
    } finally {
      await withClient(world.admin('prb_central'), async (client) => {
        await client.query('set session_replication_role = replica');
        await client.query("delete from drive_database where drive_code = 'other_2024'");
      });
    }
  });

  it('TC-R1-131-16 the public PDF changes only with the approval of another person', async () => {
    const first = await waiting();
    expect(await listPublicPdfs(app)).toEqual([]);
    expect(await approve(first, sa)).toEqual({ ok: false, code: 'approver_is_uploader' });
    expect(await approve(newId())).toEqual({ ok: false, code: 'upload_not_found' });
    expect(await approve(first)).toEqual({ ok: true, replaced: null });
    expect(await listPublicPdfs(app)).toEqual([
      { driveCode: CODE, objectKey: `files/${CODE}/${first}`, sizeBytes: 1234, publishedAt: NOW },
    ]);
    const second = await waiting();
    expect((await listPublicPdfs(app))[0]?.objectKey).toContain(first);
    expect(await approve(second)).toEqual({ ok: true, replaced: first });
    expect((await listPublicPdfs(app)).map((pdf) => pdf.objectKey)).toEqual([
      `files/${CODE}/${second}`,
    ]);
    expect(await stateOf(first)).toBe('replaced');
    expect(await approve(second)).toEqual({ ok: false, code: 'official_pdf_changed' });
  });

  it('TC-R1-131-08 and TC-R1-131-15 1 PDF waits, also with confirms at the same time', async () => {
    const [a, b] = [newId(), newId()];
    await start(a);
    await start(b);
    const results = await Promise.all([settle(a), settle(a), settle(b)]);
    expect(results.filter((one) => one.ok).length).toBeGreaterThan(0);
    const states = [await stateOf(a), await stateOf(b)].sort();
    expect(states).toEqual(['pending', 'waiting']);
    expect(await start(newId())).toEqual({ ok: false, code: 'official_pdf_waiting' });
    // The same confirm again changes nothing and gives the same answer.
    const won = (await stateOf(a)) === 'waiting' ? a : b;
    const lost = won === a ? b : a;
    expect(await settle(won)).toEqual({ ok: true, state: 'waiting', changed: false });
    expect(await settle(lost)).toEqual({ ok: false, code: 'official_pdf_waiting' });
  });

  it('TC-R1-131-11 a refused file stays refused', async () => {
    const id = newId();
    await start(id);
    expect(await settle(id, 'wrong_type')).toMatchObject({ state: 'refused', changed: true });
    expect(await readPdfUpload(admin, CODE, id)).toMatchObject({
      state: 'refused',
      refusalCode: 'wrong_type',
    });
    expect(await settle(id)).toMatchObject({ state: 'refused', changed: false });
    expect(await approve(id)).toEqual({ ok: false, code: 'official_pdf_changed' });
    expect(await remove(id, 'waiting')).toEqual({ ok: false, code: 'official_pdf_changed' });
  });

  it('TC-R1-131-17 2 approvals, and an approve and a remove, at the same time: 1 change of each', async () => {
    const first = await waiting();
    const twice = await Promise.all([approve(first), approve(first)]);
    expect(twice.map((one) => one.ok).sort()).toEqual([false, true]);
    const second = await waiting();
    const [approved, removed] = await Promise.all([approve(second), remove(second, 'waiting')]);
    expect([approved.ok, removed.ok].sort()).toEqual([false, true]);
    expect(approved.ok ? removed : approved).toEqual({ ok: false, code: 'official_pdf_changed' });
    expect(await stateOf(second)).toBe(approved.ok ? 'public' : 'removed');
  });

  it('TC-R1-131-18 a waiting and a public PDF can go; the read shows the last removed one', async () => {
    const first = await waiting();
    expect(await remove(first, 'waiting', sa)).toEqual({ ok: true });
    const second = await waiting();
    await approve(second);
    expect(await readOfficialPdfs(admin, CODE)).toMatchObject({
      waiting: null,
      public: { uploadId: second, uploadedBy: sa, approvedBy: sb, approvedAt: NOW },
      removed: { uploadId: first, endedBy: sa, endedAt: NOW, endReason: 'Wrong' },
    });
    // A page from before the approval: the public PDF stays.
    expect(await remove(second, 'waiting')).toEqual({ ok: false, code: 'official_pdf_changed' });
    expect(await stateOf(second)).toBe('public');
    expect(await remove(second, 'public')).toEqual({ ok: true });
    expect(await listPublicPdfs(app)).toEqual([]);
    expect(await remove(second, 'public')).toEqual({ ok: false, code: 'official_pdf_changed' });
  });

  it('TC-R1-131-13 a confirm by another person, or of an unknown upload', async () => {
    const id = newId();
    await start(id);
    const other = await step(sb, (trx) =>
      settlePdfUpload(trx, { ...at(id), actorId: sb, refusalCode: null }),
    );
    expect(other).toEqual({ ok: false, code: 'upload_not_found' });
    expect(await settle(newId())).toEqual({ ok: false, code: 'upload_not_found' });
    expect(await readPdfUpload(admin, 'kp_si_2023', id)).toBeUndefined();
  });
});
