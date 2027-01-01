// The re-check reads the submitted applications of the drive database (R1-92, TC-R1-92-40 to
// TC-R1-92-46, TC-R1-92-58). The applications come from the candidate API. Where a test needs the
// admin API, the app has no test port, as in production.
import { createDriveConnections, loadDriveConnectionsConfig } from '@prb/db/connections';
import type { DriveDatabase } from '@prb/db/connections';
import {
  MARK_CHUNK,
  collectRecheck,
  readVersionConfig,
  type ApplicationSource,
  type LoadedDriveConfig,
  type RecheckEntry,
  type SourceRow,
} from '@prb/drive-config/publish';
import { driveDb, withAdmin } from '@prb/test-world';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Logger } from 'pino';
import { afterEach, describe, expect, it } from 'vitest';
import { snapshotFactsOf, parseSnapshot } from '../src/application/snapshot.js';
import { DriveConnectionsHolder } from '../src/application/drive-connections.provider.js';
import { driveApplications } from '../src/drive-publish/drive-applications.js';
import { DOMICILE_COLUMN, GENDER_COLUMN } from '../src/drives/application-columns.js';
import { DrivePublishService } from '../src/drive-publish/drive-publish.service.js';
import { RECHECK_SOURCE } from '../src/drive-publish/tokens.js';
import type { ApiApp } from './account-world.js';
import {
  ADDR_HILL,
  ADDR_PLAIN,
  EFR,
  areaCand,
  efrBody,
  efrDrive,
  efrEdit,
  fillEfr,
  moveAddress,
  seedAreaMasters,
} from './area-world.js';
import { seedVersion } from './drive-list-world.js';
import {
  DE,
  E1,
  E3,
  E4,
  E_MID,
  applicationOf,
  body,
  editDrive,
  editToken,
  laterVersion,
  moveTo,
  save,
  setState,
  submittedOn,
  type Submitted,
} from './edit-world.js';
import { useHoldWorld, type HoldWorld } from './hold-world.js';
import { T1, setClock, submit } from './submit-world.js';

const world = useHoldWorld();

type JsonObject = Record<string, unknown>;

const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const SILENT = { error: () => undefined } as unknown as Logger;

/** The source with the login of the admin group. */
function sourceOf(w: HoldWorld): ApplicationSource {
  const holder = new DriveConnectionsHolder(() =>
    createDriveConnections(
      loadDriveConnectionsConfig({ ...process.env, CENTRAL_DATABASE_URL: w.pg.adminGroupUrl }),
    ),
  );
  closers.push(() => holder.onModuleDestroy());
  return driveApplications(holder, SILENT);
}

async function configOf(w: HoldWorld, code: string, version: number): Promise<LoadedDriveConfig> {
  const found = await readVersionConfig(w.centralDb(), code, version);
  if (!found.ok) throw new Error(`no version ${String(version)}`);
  return found.config;
}

/** The re-check from version 1 to version 2 with no HTTP. */
async function recheck(w: HoldWorld, code: string, source: ApplicationSource) {
  const entries: RecheckEntry[] = [];
  const run = await collectRecheck(source, {
    driveCode: code,
    oldConfig: await configOf(w, code, 1),
    newConfig: await configOf(w, code, 2),
    configOf: () => Promise.resolve(null),
    emit: (group) => {
      entries.push(...group);
      return Promise.resolve();
    },
  });
  return [...entries, ...run.rest];
}

async function pageOf(source: ApplicationSource, code: string): Promise<readonly SourceRow[]> {
  return source.page(code, { afterId: 0, limit: 1000 });
}

// Each band of the age rule with the upper age 28.
function upperAge28(config: JsonObject): void {
  const age = (config.rules as JsonObject).age as { bands: JsonObject[] };
  for (const band of age.bands) band.maxYears = 28;
}

/** 3 applications under version 1 (on the age date: 27 years, 29 years, and 28 years and 5 months
 *  with the category SC), and version 2 with the upper age 28 for each category, approved by 2
 *  persons. */
async function approvedCorrigendum(w: HoldWorld): Promise<Submitted[]> {
  const c = await w.capp();
  await editDrive(w, DE);
  const made: Submitted[] = [];
  for (const person of [E1, E3, E4]) {
    made.push(await submittedOn(w, c, DE, person, { service: 'N' }));
  }
  await seedVersion(w, {
    code: DE,
    version: 2,
    publish: false,
    edit: laterVersion(upperAge28),
  });
  const { seeded } = await w.seedStaff('SA1');
  const { seeded: prb } = await w.seedStaff('PA3');
  await w.pg.guardOff('prb_central', (client) =>
    client.query(
      "insert into public.drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at) select drive_code, version, 'approved', content_hash, $2, now(), $3, now() from public.drive_config_version where drive_code = $1 and version = 2",
      [DE, seeded.account.id, prb.account.id],
    ),
  );
  return made;
}

const V2 = `/admin/v1/drives/${DE}/versions/2`;

async function send(
  w: HoldWorld,
  name: 'SA1' | 'PA1',
  method: 'get' | 'post',
  path: string,
  content?: object,
) {
  const { m, cookie } = await w.staff(name);
  return m.send(method, path, { cookie, ...(content === undefined ? {} : { body: content }) });
}

async function publishState(w: HoldWorld): Promise<unknown> {
  const rows = await w.central((client) =>
    client.query<JsonObject>(
      'select state from public.drive_config_publish where drive_code = $1 and version = 2',
      [DE],
    ),
  );
  return rows.rows[0]?.state;
}

function runRows(w: HoldWorld): Promise<JsonObject[]> {
  return w.central(
    async (client) =>
      (
        await client.query<JsonObject>(
          'select state, failure, checked, total from public.drive_config_recheck where drive_code = $1 order by id',
          [DE],
        )
      ).rows,
  );
}

async function clearRechecks(w: HoldWorld): Promise<void> {
  await w.pg.guardOff('prb_central', async (client) => {
    await client.query('delete from public.drive_config_recheck_mark');
    await client.query('delete from public.drive_config_recheck_item');
    await client.query('delete from public.drive_config_recheck');
  });
}

describe('the app with no test port', () => {
  afterEach(() => clearRechecks(world()));

  it('TC-R1-92-58 the service has the real source', async () => {
    const { m } = await world().seedStaff('SA1');
    const service = m.app.get(DrivePublishService, { strict: false });
    expect(service.source).toBe(m.app.get(RECHECK_SOURCE, { strict: false }));
  });

  it('TC-R1-92-40 a corrigendum checks the applications of the candidate API', async () => {
    const w = world();
    const [, second, third] = await approvedCorrigendum(w);
    const res = await send(w, 'SA1', 'post', `${V2}/publish`, {});
    expect(res.status, res.text).toBe(200);
    expect(res.body).toMatchObject({
      state: 'awaiting_recheck',
      recheck: { checked: 3, notEligible: 2, feeChanged: 0 },
    });
    const list = await send(w, 'PA1', 'get', `${V2}/recheck`);
    expect(list.body).toMatchObject({
      total: 3,
      checked: 3,
      cancelled: 0,
      undecided: 0,
      late: 0,
      changedSince: 0,
    });
    expect((list.body as { notEligible: JsonObject[] }).notEligible).toStrictEqual(
      [second, third].map((entry) => ({
        applicationId: entry?.applicationNo,
        status: 'submitted',
        ageResult: 'over_age',
        failedRules: ['age'],
      })),
    );
  });

  it('TC-R1-92-44 a drive database that does not answer stops the publish', async () => {
    const w = world();
    await approvedCorrigendum(w);
    await w.pg.guardOff('prb_central', (client) =>
      client.query('update public.drive_database set port = 1 where drive_code = $1', [DE]),
    );
    const res = await send(w, 'SA1', 'post', `${V2}/publish`, {});
    expect(res.status, res.text).toBe(503);
    expect(res.body).toMatchObject({ error: 'recheck_unavailable' });
    expect(await runRows(w)).toStrictEqual([]);
    expect(await publishState(w)).toBe('approved');
    const { m } = await w.seedStaff('SA1');
    const logs = m.logs.lines.join('\n');
    expect(logs).toContain('"errorCode":"drive_unavailable"');
    expect(logs).not.toContain('ECONNREFUSED');
  });

  it('TC-R1-92-44 (row) a snapshot that cannot be read stops the publish', async () => {
    const w = world();
    const [first] = await approvedCorrigendum(w);
    await w.pg.guardOff(driveDb(DE), (client) =>
      client.query(
        "update public.application set profile_snapshot = profile_snapshot #- '{personal,category}' where id = $1",
        [first?.applicationId],
      ),
    );
    const res = await send(w, 'SA1', 'post', `${V2}/publish`, {});
    expect(res.status, res.text).toBe(503);
    expect(await runRows(w)).toStrictEqual([
      { state: 'failed', failure: 'application_unreadable', checked: 0, total: 3 },
    ]);
    const { m } = await w.seedStaff('SA1');
    const logs = m.logs.lines.join('\n');
    for (const text of [E1.name, E1.dob, E1.mobile, first?.applicationNo ?? 'x']) {
      expect(logs).not.toContain(text);
      expect(res.text).not.toContain(text);
    }
    const view = await send(w, 'PA1', 'get', V2);
    expect(view.body).toMatchObject({
      state: 'approved',
      recheck: null,
      recheckRun: { state: 'failed', failure: 'application_unreadable', total: 3 },
    });
  });

  it('TC-R1-92-46 an open submit and a run do not wait for each other', async () => {
    const w = world();
    const [first] = await approvedCorrigendum(w);
    await withAdmin(w.pg, driveDb(DE), async (client) => {
      await client.query('begin');
      await client.query('set local session_replication_role = replica');
      // A submit: a new row with the next ID, and the lock of a row that exists.
      await client.query(
        "insert into public.application (application_no, name, candidate_id, state, dob, gender, caste, post, post_preferences, extra_fields, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at, domicile_state) select application_no || '9', name, gen_random_uuid()::text, state, dob, gender, caste, post, post_preferences, extra_fields, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at, domicile_state from public.application where id = $1",
        [first?.applicationId],
      );
      await client.query('select 1 from public.application where id = $1 for update', [
        first?.applicationId,
      ]);
      const res = await send(w, 'SA1', 'post', `${V2}/publish`, {});
      expect(res.body).toMatchObject({ recheck: { checked: 3 } });
      await client.query('commit');
    });
    const stale = await send(w, 'PA1', 'post', `${V2}/recheck/approve`, {});
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: 'recheck_stale' });
    const late = await send(w, 'PA1', 'post', `${V2}/recheck/approve`, { includeLate: true });
    expect(late.status, late.text).toBe(200);
    const list = await send(w, 'PA1', 'get', `${V2}/recheck`);
    expect(list.body).toMatchObject({ total: 4, checked: 4, late: 1, changedSince: 0 });
  });
});

describe('the source', () => {
  it('TC-R1-92-41 (and TC-R1-87-65) a new area field takes the address of the snapshot', async () => {
    const w = world();
    const c: ApiApp = await w.capp();
    setClock(w, T1);
    await seedAreaMasters(w);
    await efrDrive(w, noArea);
    const hill = await areaCand(w, c, ADDR_HILL);
    const { version } = await fillEfr(c, hill, false);
    const sent = await efrBody(c, hill.cookie, version);
    expect((await submit(c, hill.cookie, EFR, sent)).status).toBe(200);
    await seedVersion(w, { code: EFR, version: 2, publish: false, edit: efrV2 });
    expect((await moveAddress(w, hill, ADDR_PLAIN)).status).toBe(200);

    const source = sourceOf(w);
    expect(await recheck(w, EFR, source)).toStrictEqual([]);
    // The control: with the address of today, the application would be on the list.
    await w.pg.guardOff(driveDb(EFR), (client) =>
      client.query(
        "update public.application set profile_snapshot = jsonb_set(profile_snapshot, '{address,permanent,subdivision,code}', '\"57\"')",
      ),
    );
    expect(await recheck(w, EFR, source)).toMatchObject([
      { kind: 'not_eligible', failedRules: ['bengali_required'] },
    ]);
  });

  it('TC-R1-92-42 an edit of a profile field counts, with the day of the edit', async () => {
    const w = world();
    const c = await w.capp();
    await editDrive(w, DE);
    const made = await submittedOn(w, c, DE, E1);
    const source = sourceOf(w);
    const own = await configOf(w, DE, 1);
    const [before] = await pageOf(source, DE);
    expect(before).toMatchObject({ mark: 1, cancelled: false, configVersion: 1 });
    expect(before?.at?.toISOString()).toBe(T1);
    expect(before?.valuesFor(own, own, undefined)).toMatchObject({ category: 'G' });

    await moveTo(w, c, made, E_MID);
    const token = await editToken(w, c, made, DE);
    const res = await save(c, made.cookie, DE, body(token, { category: 'O' }));
    expect(res.status, res.text).toBe(200);
    const [after] = await pageOf(source, DE);
    expect(after).toMatchObject({ mark: 2, applicationId: made.applicationNo });
    expect(after?.at?.toISOString()).toBe(w.now().toISOString());
    expect(after?.valuesFor(own, own, undefined)).toMatchObject({ category: 'O' });
  });

  it('TC-R1-92-43 the queries read only what the re-check needs', async () => {
    const w = world();
    const c = await w.capp();
    await editDrive(w, DE);
    const made = await submittedOn(w, c, DE, E1);
    const queries: string[] = [];
    const url = new URL(w.pg.adminGroupUrl);
    url.pathname = `/${driveDb(DE)}`;
    const db = new Kysely<DriveDatabase>({
      dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url.href }) }),
      log: (event) => {
        queries.push(event.query.sql);
      },
    });
    closers.push(() => db.destroy());
    const holder = { get: () => Promise.resolve(db) } as unknown as DriveConnectionsHolder;
    const source = driveApplications(holder, SILENT);
    const [row] = await pageOf(source, DE);
    await source.rows(DE, [Number(made.applicationId)]);
    await source.sums(DE, 2);
    await source.changed(DE, 2, new Map([[0, Buffer.alloc(MARK_CHUNK)]]));

    const text = queries.join('\n');
    // 4 reads, each in its own read-only transaction.
    expect(text.match(/read only/g)).toHaveLength(4);
    expect(text).not.toMatch(/\b(insert|update|delete)\b/i);
    // The exact columns of a page.
    const page = queries.find((query) => query.includes('"application_no"')) ?? '';
    const columns = page.slice(0, page.indexOf(' from "application"')).match(/"\w+"/g) ?? [];
    expect([...new Set(columns)].sort()).toStrictEqual(
      [
        'application_no',
        'birth_date',
        'cancelled',
        'caste',
        'config_version',
        'district_code',
        'dob',
        DOMICILE_COLUMN,
        'edited_at',
        'extra_fields',
        GENDER_COLUMN,
        'graduation',
        'higher_secondary',
        'id',
        'madhyamik',
        'mark',
        'post',
        'post_preferences',
        'profile_category',
        'profile_gender',
        'state_code',
        'subdivision_code',
        'submitted_at',
      ]
        .map((name) => `"${name}"`)
        .sort(),
    );
    expect(text).toMatch(/"id" > \$/);
    expect(text).not.toMatch(/offset|select \*|for (update|share)/i);
    for (const column of [
      '"name"',
      'candidate_id',
      '"place"',
      'declaration',
      'checklist',
      'motherName',
      'fatherName',
      'contact',
      'mobile',
      'line',
    ]) {
      expect(text, column).not.toContain(column);
    }
    // The 6 values are those of the eligibility check of the submit.
    const stored = await applicationOf(w, DE, made.id);
    const snapshot = parseSnapshot(stored?.profile_snapshot);
    const facts = snapshot === null ? null : snapshotFactsOf(snapshot);
    const paths = [...text.matchAll(/#>> '\{([^}]+)\}'/g)].map((match) => match[1]);
    expect(new Set(paths)).toStrictEqual(
      new Set([
        'personal,dateOfBirth',
        'personal,gender',
        'personal,category',
        'address,permanent,state,code',
        'address,permanent,district,code',
        'address,permanent,subdivision,code',
      ]),
    );
    // And the 3 exam years of the form (R1-152).
    expect(
      [...text.matchAll(/education\[\*\] \? \(@\.level == "(\w+)"\)\.(\w+)/g)].map((m) => m[2]),
    ).toSatisfy((keys: string[]) => keys.length >= 3 && keys.every((key) => key === 'year'));
    const own = await configOf(w, DE, 1);
    expect(row?.valuesFor(own, own, undefined)).toMatchObject({ birth_date: facts?.dateOfBirth });
  });

  it('TC-R1-92-47 a new year field takes the snapshot, and an edited choice stays', async () => {
    const w = world();
    const c = await w.capp();
    await editDrive(w, DE);
    const made = await submittedOn(w, c, DE, E1);
    // Version 2 has no OBC, only OBC-A and OBC-B.
    await seedVersion(w, {
      code: DE,
      version: 2,
      publish: false,
      edit: laterVersion((config) => {
        Reflect.deleteProperty(config, 'editWindow');
        config.rules = withoutObc(config.rules);
      }),
    });
    // The profile of an OBC candidate who chose G in the edit window.
    await w.pg.guardOff(driveDb(DE), (client) =>
      client.query(
        "update public.application set caste = 'G', profile_snapshot = jsonb_set(profile_snapshot, '{personal,category}', '\"OBC\"')",
      ),
    );
    const [row] = await pageOf(sourceOf(w), DE);
    const stored = await applicationOf(w, DE, made.id);
    const snapshot = parseSnapshot(stored?.profile_snapshot);
    const year = snapshot?.education.find((item) => item.level === 'madhyamik')?.year;
    const full = await configOf(w, DE, 1);
    // Version 1 as if it did not ask for the year.
    const fields = full.rules.form.fields.filter((field) => field.id !== 'class_x_year');
    const own = { ...full, rules: { ...full.rules, form: { ...full.rules.form, fields } } };
    const target = await configOf(w, DE, 2);
    expect(year).toBeTypeOf('number');
    expect(row?.valuesFor(own, target, undefined)).toMatchObject({
      class_x_year: year,
      category: 'G',
    });
  });

  it('TC-R1-92-45 cancelled, held and not submitted rows', async () => {
    const w = world();
    const c = await w.capp();
    await editDrive(w, DE);
    const cancelled = await submittedOn(w, c, DE, E1);
    const held = await submittedOn(w, c, DE, E4);
    await setState(w, DE, cancelled.id, 'cancelled');
    await setState(w, DE, held.id, 'held');
    await w.pg.guardOff(driveDb(DE), (client) =>
      client.query(
        "insert into public.application (application_no, name) values ('OLD-1', 'Test Name')",
      ),
    );
    const source = sourceOf(w);
    expect(await pageOf(source, DE)).toMatchObject([
      { applicationId: cancelled.applicationNo, cancelled: true, mark: 2, status: 'submitted' },
      { applicationId: held.applicationNo, cancelled: false, mark: 1, status: 'submitted' },
    ]);
    const { count, sums } = await source.sums(DE, 2);
    expect(count).toBe(2);
    expect([...sums.values()].reduce((a, b) => a + b, 0)).toBe(3);
    expect((await source.sums(DE, 1)).count).toBe(0);
    // TC-R1-92-24: a payment and the end of a hold change no mark.
    await setState(w, DE, held.id, 'submitted');
    await w.pg.guardOff(driveDb(DE), (client) =>
      client.query(
        "update public.application set fee = 100, payment_state = 'paid' where id = $1",
        [held.applicationId],
      ),
    );
    expect([...(await source.sums(DE, 2)).sums.values()]).toStrictEqual([...sums.values()]);
    const none = new Map([[0, Buffer.alloc(MARK_CHUNK)]]);
    expect(await source.changed(DE, 1, none)).toStrictEqual([]);
    expect(await source.changed(DE, 2, none)).toStrictEqual([
      { id: Number(cancelled.applicationId), mark: 2 },
      { id: Number(held.applicationId), mark: 1 },
    ]);
    // More than 100 chunks: 1 scan with the same answer.
    const many = new Map(
      Array.from({ length: 101 }, (_, chunk) => [chunk, Buffer.alloc(MARK_CHUNK)]),
    );
    expect(await source.changed(DE, 2, many)).toStrictEqual([
      { id: Number(cancelled.applicationId), mark: 2 },
      { id: Number(held.applicationId), mark: 1 },
    ]);
    // The high bits of a stored byte are no part of the mark.
    const known = Buffer.alloc(MARK_CHUNK);
    known[Number(cancelled.applicationId) - 1] = 2 | 32;
    expect(await source.changed(DE, 2, new Map([[0, known]]))).toStrictEqual([
      { id: Number(held.applicationId), mark: 1 },
    ]);
  });
});

/** The value without the option O (OBC) in each list. */
function withoutObc(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((item: unknown) => item !== 'O' && (item as JsonObject | null)?.code !== 'O')
      .map(withoutObc);
  }
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutObc(item)]));
}

/** Version 1 of the area drive: no area field, and no rule that reads it. */
function noArea(config: JsonObject): void {
  const rules = config.rules as {
    profileAreas?: unknown;
    form: { fields: { id: string }[] };
    eligibility: { rules: { id: string }[] };
  };
  Reflect.deleteProperty(rules, 'profileAreas');
  rules.form.fields = rules.form.fields.filter((field) => field.id !== 'hill_area');
  rules.eligibility.rules = rules.eligibility.rules.filter(
    (rule) => rule.id !== 'bengali_required',
  );
}

function efrV2(config: JsonObject): void {
  efrEdit()(config);
  (config.rules as JsonObject).version = `${EFR}.v2`;
}
