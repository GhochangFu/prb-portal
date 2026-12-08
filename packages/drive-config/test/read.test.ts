// Tests of the read functions for the prb_app login (design §8.3 "go back to an earlier version",
// §8.4 point 4, §8.6): a recorded version reads back equal to its file, and a changed content is
// refused.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { createDriveDatabase } from '@prb/db';
import { loadDriveConfig } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import { evaluateApplication } from '@prb/rules';
import type { RuleConfig } from '@prb/rules';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { latestConfigVersion, readConfigVersion } from '../src/index.js';
import { corrigendum, createdLines, record, removeTrees, tree } from './support/record.js';
import { CODE, REPO_DRIVES_ROOT, configPath, sample32 } from './support/trees.js';
import type { JsonObject } from './support/trees.js';
import { MIGRATOR_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

const BN_CODE = 'test_drive_bn';
const WBP_CODE = 'wbp_cons_2024';
/** The drive whose rows the test "(changed)" changes; no other test reads it. */
const CHANGED_CODE = 'test_changed';

/** The 3 texts of TC-R1-10-55: a Bengali name, a label with SQL text, a help text with EXEC. */
const TEXTS = [
  'কলকাতা পুলিশ কনস্টেবল ২০২৪',
  "Robert'); DROP TABLE drive_config_version; --",
  'EXEC Get_ValidateDOB_SI24',
] as const;

let world: ConfigWorld;
/** A Kysely of the prb_app login on prb_central. */
let app: Kysely<unknown>;
/** The drives root with kp_cons_2024 v1 (a copy of the committed file) and v2 (corrigendum). */
let root: string;

/** The loader result of a configuration file. */
function loaded(path: string): { facts: DriveFacts; rules: RuleConfig; contentHash: string } {
  const result = loadDriveConfig(new Uint8Array(readFileSync(path)), path);
  if (!result.ok) {
    throw new Error('the test configuration does not load');
  }
  return result;
}

interface VersionRow {
  version: number;
  content_hash: string;
  content: string;
  rules_version: string;
  recorded_at: Date;
}

/** The row of drive_config_version of 1 version, as the superuser reads it. */
function versionRow(code: string, version: number): Promise<VersionRow> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<VersionRow>(
      'select version, content_hash, content, rules_version, recorded_at from drive_config_version where drive_code = $1 and version = $2',
      [code, version],
    );
    const [row] = result.rows;
    if (row === undefined) {
      throw new Error('no version row');
    }
    return row;
  });
}

/** Each object and array of a value is frozen. */
function expectDeepFrozen(value: unknown, path = 'rules'): void {
  if (typeof value !== 'object' || value === null) {
    return;
  }
  expect(Object.isFrozen(value), path).toBe(true);
  for (const [key, item] of Object.entries(value)) {
    expectDeepFrozen(item, `${path}.${key}`);
  }
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  root = await tree([{}, corrigendum()]);
  for (const version of [1, 2]) {
    const run = await record(world.migratorUrl, root, CODE, version);
    expect(run.err).toEqual([]);
    expect(run.code).toBe(0);
  }
  const wbp = await record(world.migratorUrl, REPO_DRIVES_ROOT, WBP_CODE);
  expect(wbp.err).toEqual([]);
  expect(wbp.out).toEqual(createdLines(WBP_CODE));
  const [bengali, label, help] = TEXTS;
  const bnRoot = await tree([
    {
      code: BN_CODE,
      edit: (config) => {
        (config.names as JsonObject).bn = bengali;
        const form = (config.rules as JsonObject).form as JsonObject;
        const [field] = form.fields as JsonObject[];
        if (field === undefined) {
          throw new Error('no field');
        }
        field.label = { en: label, bn: 'নাম' };
        field.help = { en: help, bn: 'সাহায্য' };
      },
    },
  ]);
  const bn = await record(world.migratorUrl, bnRoot, BN_CODE);
  expect(bn.out).toEqual(createdLines(BN_CODE));
  // A drive in state ready with no version.
  await createDriveDatabase({ code: 'test_empty' }, { url: world.migratorUrl });
  app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 2);
}, 600_000);

afterAll(async () => {
  await app.destroy();
  await removeTrees();
  await world.stop();
});

describe('read of a recorded configuration version (prb_app)', () => {
  it('TC-R1-10-54 a recorded version reads back equal to the file', async () => {
    const file = loaded(join(REPO_DRIVES_ROOT, CODE, 'v1.json'));
    const row = await versionRow(CODE, 1);
    const first = await readConfigVersion(app, CODE, 1);
    expect(first).toStrictEqual({
      ok: true,
      driveCode: CODE,
      version: 1,
      facts: file.facts,
      rules: file.rules,
      contentHash: row.content_hash,
      rulesVersion: 'kp_cons_2024.v1',
      recordedAt: row.recorded_at,
    });
    if (!first.ok) {
      throw new Error('version 1 does not read');
    }
    expect(first.contentHash).toBe(file.contentHash);
    // Also the key order of each object: both come from the canonical text.
    expect(JSON.stringify(first.facts)).toBe(JSON.stringify(file.facts));
    expect(JSON.stringify(first.rules)).toBe(JSON.stringify(file.rules));
    expectDeepFrozen(first.rules);

    // Version 2: the content of v2 (also in a transaction of the prb_app login).
    const second = await app.transaction().execute((trx) => readConfigVersion(trx, CODE, 2));
    const v2 = loaded(configPath(root, CODE, 2));
    expect(second).toMatchObject({
      ok: true,
      driveCode: CODE,
      version: 2,
      contentHash: v2.contentHash,
      rulesVersion: 'kp_cons_2024.v2',
    });
    if (!second.ok) {
      throw new Error('version 2 does not read');
    }
    expect(JSON.stringify(second.facts)).toBe(JSON.stringify(v2.facts));
    expect(JSON.stringify(second.rules)).toBe(JSON.stringify(v2.rules));
    expect(second.facts.closesAt).toBe('2024-03-31T23:59:59+05:30');

    expect(await readConfigVersion(app, CODE, 7)).toStrictEqual({
      ok: false,
      code: 'version_not_found',
    });
    expect(await readConfigVersion(app, 'no_such_drive', 1)).toStrictEqual({
      ok: false,
      code: 'drive_not_found',
    });
    expect(await latestConfigVersion(app, CODE)).toStrictEqual({ ok: true, version: 2 });
    expect(await latestConfigVersion(app, 'test_empty')).toStrictEqual({
      ok: true,
      version: null,
    });
    expect(await latestConfigVersion(app, 'no_such_drive')).toStrictEqual({
      ok: false,
      code: 'drive_not_found',
    });
  });

  it('TC-R1-10-54 (input) a bad drive code or version gives not found with no query', async () => {
    // A Kysely whose server does not exist: a query would fail.
    const closed = openDatabase<unknown>(
      parseConnectionUrl(world.urlFor('prb_app', 'x', 'prb_central').replace(/:\d+\//, ':1/')),
      1,
    );
    try {
      for (const code of ['KP_CONS_2024', 'kp;drop database prb_central', '', 'a'.repeat(54)]) {
        expect(await readConfigVersion(closed, code, 1)).toStrictEqual({
          ok: false,
          code: 'drive_not_found',
        });
        expect(await latestConfigVersion(closed, code)).toStrictEqual({
          ok: false,
          code: 'drive_not_found',
        });
      }
      for (const version of [0, -1, 1.5, 1_000_000, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(await readConfigVersion(closed, CODE, version)).toStrictEqual({
          ok: false,
          code: 'version_not_found',
        });
      }
    } finally {
      await closed.destroy();
    }
  });

  it('TC-R1-10-54 (fee order) a fee result of a recorded version equals the fee result of the file', async () => {
    const file = loaded(join(REPO_DRIVES_ROOT, CODE, 'v1.json'));
    const read = await readConfigVersion(app, CODE, 1);
    if (!read.ok) {
      throw new Error('version 1 does not read');
    }
    const fromFile = evaluateApplication(file.rules, sample32()).fee;
    const fromRead = evaluateApplication(read.rules, sample32()).fee;
    expect(fromRead).toStrictEqual(fromFile);
    expect(JSON.stringify(fromRead)).toBe(JSON.stringify(fromFile));
  });

  it('TC-R1-10-55 (read) the Bengali text and the SQL text read back byte-equal', async () => {
    const read = await readConfigVersion(app, BN_CODE, 1);
    if (!read.ok) {
      throw new Error('the Bengali drive does not read');
    }
    const [bengali, label, help] = TEXTS;
    expect(Buffer.from(read.facts.names.bn, 'utf8')).toEqual(Buffer.from(bengali, 'utf8'));
    const [field] = read.rules.form.fields;
    expect(Buffer.from(field?.label.en ?? '', 'utf8')).toEqual(Buffer.from(label, 'utf8'));
    expect(Buffer.from(field?.help?.en ?? '', 'utf8')).toEqual(Buffer.from(help, 'utf8'));
    expect(field?.label.bn).toBe('নাম');
    expect(field?.help?.bn).toBe('সাহায্য');
    const row = await versionRow(BN_CODE, 1);
    expect(read.contentHash).toBe(row.content_hash);
    const bytes = Buffer.from(row.content, 'utf8');
    for (const text of TEXTS) {
      expect(bytes.includes(Buffer.from(text, 'utf8'))).toBe(true);
    }
  });

  it('TC-R1-10-56 each version gives its own version text to the engine', async () => {
    const texts: (string | null)[] = [];
    for (const [code, version] of [
      [CODE, 1],
      [CODE, 2],
      [WBP_CODE, 1],
    ] as const) {
      const read = await readConfigVersion(app, code, version);
      if (!read.ok) {
        throw new Error(`${code} ${String(version)} does not read`);
      }
      const result = evaluateApplication(read.rules, sample32());
      const row = await versionRow(code, version);
      expect(result.configVersion).toBe(row.rules_version);
      expect(result.configVersion).toBe(read.rulesVersion);
      texts.push(result.configVersion);
    }
    expect(texts).toEqual(['kp_cons_2024.v1', 'kp_cons_2024.v2', 'wbp_cons_2024.v1']);
    expect(new Set(texts).size).toBe(3);
  });

  // This test changes rows only of its own drive CHANGED_CODE: the other tests do not depend on
  // the order of the tests.
  it('TC-R1-10-54 (changed) a content of another version or a changed content is refused', async () => {
    const changedRoot = await tree([{ code: CHANGED_CODE }, corrigendum(2, CHANGED_CODE)]);
    for (const version of [1, 2]) {
      const run = await record(world.migratorUrl, changedRoot, CHANGED_CODE, version);
      expect(run.err).toEqual([]);
      expect(run.code).toBe(0);
    }
    expect(await readConfigVersion(app, CHANGED_CODE, 2)).toMatchObject({ ok: true, version: 2 });

    // As prb_migrator: version 8 with the content and the hash of version 1.
    const first = await versionRow(CHANGED_CODE, 1);
    await withClient(world.as('prb_migrator', MIGRATOR_PASSWORD, 'prb_central'), (client) =>
      client.query(
        'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 8, $2, $3, $4)',
        [CHANGED_CODE, first.content_hash, first.content, `${CHANGED_CODE}.v8`],
      ),
    );
    expect(await readConfigVersion(app, CHANGED_CODE, 8)).toStrictEqual({
      ok: false,
      code: 'invalid_content',
    });

    // A superuser changes 1 character of the content of version 2.
    await withClient(world.admin('prb_central'), async (client) => {
      await client.query(
        'alter table drive_config_version disable trigger drive_config_version_insert_only',
      );
      try {
        // It is not made again: the changed row does not pass it.
        await client.query(
          'alter table drive_config_version drop constraint drive_config_version_content_hash_check',
        );
        await client.query(
          "update drive_config_version set content = overlay(content placing 'X' from 3 for 1) where drive_code = $1 and version = 2",
          [CHANGED_CODE],
        );
      } finally {
        await client.query(
          'alter table drive_config_version enable trigger drive_config_version_insert_only',
        );
      }
    });
    const changed = await readConfigVersion(app, CHANGED_CODE, 2);
    expect(changed).toStrictEqual({ ok: false, code: 'content_hash_mismatch' });
    expect(changed).not.toHaveProperty('facts');
    expect(changed).not.toHaveProperty('rules');
  });
});
