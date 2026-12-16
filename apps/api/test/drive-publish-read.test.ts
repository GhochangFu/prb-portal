// The read routes of the configuration publish (R1-29, design §8.3, §8.4, §10, §14, §16): the drive
// list of the console, the version list, the version view with the result of the stored test
// candidates, and the compare of 2 versions. Each read writes 1 audit event; a refused read writes
// none. A bad drive code makes no query.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DRIVES,
  compareOf,
  usePublishWorld,
  versionOf,
  versionsOf,
  type PublishWorld,
} from './publish-world.js';
import { IPA, expectActor, expectError, type Row } from './staff-world.js';

const world = usePublishWorld();

const CODE = 'kp_cons_2024';
const NAME_EN = 'KP Constable / Lady Constable 2024';
const ENTRY_KEYS = [
  'contentHash',
  'decidedAt',
  'decidedBy',
  'liveAt',
  'preparedAt',
  'preparedBy',
  'publishedAt',
  'publishedBy',
  'recordedAt',
  'refusalReason',
  'state',
  'version',
  'withdrawalReason',
  'withdrawnAt',
  'withdrawnBy',
];
// The drive codes of `G`, in the order of the code.
const ALL_CODES = [
  'kp_cons_2024',
  'kp_si_2023',
  't_creating',
  't_empty',
  't_failed',
  'wbp_cons_2024',
  'wbp_si_2024',
];

// The changes of TC-R1-29-26 (from version 1 to version 2).
const DATES_1_2 = [
  {
    path: 'closesAt',
    item: 'closesAt',
    change: 'changed',
    old: '2024-03-29T23:59:59+05:30',
    new: '2024-03-31T23:59:59+05:30',
  },
];
const FEES_1_2 = [
  {
    path: 'rules.fee.rows[1].applicationFee',
    item: 'fee row fee_full',
    change: 'changed',
    old: 15000,
    new: 16000,
  },
];
const OTHER_1_3 = [
  {
    path: 'advertisementNo',
    item: 'advertisementNo',
    change: 'changed',
    old: 'KPCONSLADYCONS24',
    new: 'KPCONSLADYCONS24/C2',
  },
];

interface Person {
  id: string;
  name: string;
}

interface Entry {
  version: number;
  state: string;
  contentHash: string;
  preparedBy: Person | null;
  decidedBy: Person | null;
  publishedBy: Person | null;
}

interface VersionList {
  driveCode: string;
  names: { en: string; bn: string } | null;
  publishedVersion: number | null;
  versions: Entry[];
}

interface Change {
  path: string;
  old: unknown;
  new: unknown;
}

function entryOf(list: VersionList, version: number): Entry {
  const found = list.versions.find((entry) => entry.version === version);
  if (found === undefined) throw new Error(`no version ${String(version)}`);
  return found;
}

// The version list of kp_cons_2024 in `G2` (TC-R1-29-04).
async function expectG2List(w: PublishWorld, res: request.Response): Promise<void> {
  expect(res.status).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  const body = res.body as VersionList;
  expect(body.driveCode).toBe(CODE);
  expect(body.publishedVersion).toBe(1);
  expect(body.names?.en).toBe(NAME_EN);
  expect(body.versions.map((entry) => entry.version)).toEqual([3, 2, 1]);
  for (const entry of body.versions) {
    expect(Object.keys(entry).sort()).toEqual(ENTRY_KEYS);
    expect(entry).not.toHaveProperty('content');
    expect(entry.contentHash).toBe(await w.hashOf(CODE, entry.version));
  }
  const sa1 = w.account('SA1').account.id;
  const sa2 = w.account('SA2').account.id;
  expect(entryOf(body, 3)).toMatchObject({
    state: 'recorded',
    preparedBy: null,
    decidedBy: null,
    publishedBy: null,
  });
  expect(entryOf(body, 2)).toMatchObject({
    state: 'approved',
    preparedBy: { id: sa1, name: 'RINA DAS' },
    decidedBy: { id: sa2, name: 'TAPAS GHOSH' },
    publishedBy: null,
  });
  const first = entryOf(body, 1);
  expect(first.state).toBe('published');
  expect(first.publishedBy?.id).toBe(sa1);
}

// The same changes with old and new swapped.
function swapped(changes: readonly Change[]): Change[] {
  return changes.map((change) => ({ ...change, old: change.new, new: change.old }));
}

describe('the read routes of the configuration publish', () => {
  it('TC-R1-29-04 the version list has the state and the persons of each version', async () => {
    const w = world();
    await w.g2();
    await expectG2List(w, await w.send('SA1', 'get', versionsOf(CODE)));
  });

  it('TC-R1-29-05 a PRB admin reads each drive', async () => {
    const w = world();
    await w.g2();
    const own = await w.send('SA1', 'get', versionsOf(CODE));
    const res = await w.send('PA1', 'get', versionsOf(CODE));
    await expectG2List(w, res);
    expect(res.body).toStrictEqual(own.body);

    const empty = await w.send('PA1', 'get', versionsOf('t_empty'));
    expect(empty.status).toBe(200);
    expect(empty.body).toStrictEqual({
      driveCode: 't_empty',
      names: null,
      publishedVersion: null,
      versions: [],
    });
    const failed = await w.send('PA1', 'get', versionsOf('t_failed'));
    expect(failed.status).toBe(200);
    const versions = (failed.body as VersionList).versions;
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ version: 1, state: 'recorded' });
  });

  it('TC-R1-29-06 a bad drive code gives 404 and makes no query', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    const start = (await w.statementLog()).length;
    const before = await w.auditCounts();
    const long = `a${'b'.repeat(53)}`;
    const codes = [
      'zz99',
      'KP_CONS_2024',
      `a${'b'.repeat(52)}`,
      long,
      "kp_cons_2024'--",
      'kp_cons_2024%20or%201=1',
      'kp_cons_2024%0A',
    ];
    for (const code of codes) {
      expectError(await w.send('SA1', 'get', versionsOf(code)), 404, 'drive_not_found');
    }
    const log = (await w.statementLog()).slice(start);
    // The statement log is on: the guard read the account of each request.
    expect(log).toContain('staff_account');
    for (const text of ["'--", 'or 1=1', 'KP_CONS_2024', long]) {
      expect(log, text).not.toContain(text);
    }
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-29-07 a read writes 1 audit event', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    const before = await w.auditCounts();
    const res = await w.send('SA1', 'get', versionsOf(CODE));
    expect(res.status).toBe(200);
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    expect(after.change - before.change).toBe(0);
    const events = await w.auditEvents('drive_config.versions_read');
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({
      action: 'drive_config.versions_read',
      object_type: 'drive',
      object_id: CODE,
    });
    expectActor(event, w.account('SA1').account, IPA, res);

    expectError(await w.send(null, 'get', versionsOf(CODE)), 401, 'unauthorized');
    expect(await w.auditCounts()).toStrictEqual(after);
  });

  it('TC-R1-29-19 the version view shows the result of each test candidate', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', 'wbp_si_2024', 1);
    const report = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, 'wbp_si_2024', 'v1.report.json'), 'utf8'),
    ) as { total: number; results: unknown[] };
    const res = await w.send('SA2', 'get', versionOf('wbp_si_2024', 1));
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Record<string, unknown> & {
      testCandidates: Record<string, unknown>;
    };
    expect(body).toMatchObject({
      driveCode: 'wbp_si_2024',
      publishedVersion: null,
      version: 1,
      state: 'prepared',
      preparedBy: { id: w.account('SA1').account.id, name: 'RINA DAS' },
      recheck: null,
    });
    expect(body).not.toHaveProperty('content');
    const { testCandidates } = body;
    expect(testCandidates.status).toBe('passed');
    expect(testCandidates.failed).toBe(0);
    expect(testCandidates.total).toBe(report.total);
    expect(testCandidates.passed).toBe(report.total);
    expect(testCandidates.results).toStrictEqual(report.results);
    const events = await w.auditEvents('drive_config.version_read');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ object_type: 'drive_config', object_id: 'wbp_si_2024/1' });
    expectActor(events[0] as Row, w.account('SA2').account, IPA, res);

    expectError(await w.send(null, 'get', versionOf('wbp_si_2024', 1)), 401, 'unauthorized');
    expectError(await w.send('PU1', 'get', versionOf('wbp_si_2024', 1)), 403, 'forbidden');
    expect(await w.auditEvents('drive_config.version_read')).toHaveLength(1);
  });

  it('TC-R1-29-93 the version view has the labels of the fields and the documents of its configuration', async () => {
    const w = world();
    const PHOTO = { en: 'Photograph', bn: 'ছবি' };
    await w.recordEdited('kp_si_2023', 2, (config) => {
      (config.rules as Record<string, unknown>).documents = [{ id: 'photo', label: PHOTO }];
    });
    const config = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, 'kp_si_2023', 'v1.json'), 'utf8'),
    ) as { rules: { form: { fields: { id: string; label: { en: string; bn: string } }[] } } };
    const res = await w.send('SA1', 'get', versionOf('kp_si_2023', 2));
    expect(res.status).toBe(200);
    type Labels = Record<string, { en: string; bn: string }>;
    const body = res.body as {
      labels: { fields: Labels; documents: Labels };
      testCandidates: { results: { visibleFields: string[]; requiredDocuments: string[] }[] };
    };
    expect(Object.keys(body.labels).sort()).toEqual(['documents', 'fields']);
    // Each field of the configuration of the version, in English and Bengali.
    expect(body.labels.fields).toStrictEqual(
      Object.fromEntries(config.rules.form.fields.map((field) => [field.id, field.label])),
    );
    expect(body.labels.fields.birth_date).toStrictEqual({
      en: 'Date of birth',
      bn: 'জন্ম তারিখ',
    });
    expect(body.labels.fields.gender).toStrictEqual({ en: 'Gender', bn: 'লিঙ্গ' });
    expect(body.labels.documents).toStrictEqual({ photo: PHOTO });
    // The test candidates show these IDs.
    const [first] = body.testCandidates.results;
    expect(first?.visibleFields).toEqual(expect.arrayContaining(['birth_date', 'gender']));
    expect(first?.requiredDocuments).toEqual(['photo']);
    // An ID that is not in the configuration has no entry.
    expect(body.labels.fields).not.toHaveProperty('no_such_field');
    expect(body.labels.documents).not.toHaveProperty('birth_date');

    // Version 1 has no document: an empty map.
    const first1 = await w.send('SA1', 'get', versionOf('kp_si_2023', 1));
    expect((first1.body as typeof body).labels.documents).toStrictEqual({});
  });

  it('TC-R1-29-93 (unreadable) a version whose content cannot be loaded has empty label maps', async () => {
    const w = world();
    await w.changeContent('wbp_si_2024', 1);
    const res = await w.send('SA1', 'get', versionOf('wbp_si_2024', 1));
    expect(res.status, res.text).toBe(200);
    expect((res.body as { labels: unknown }).labels).toStrictEqual({ fields: {}, documents: {} });
  });

  it('TC-R1-29-19 (errors) a bad version text gives 400, an unknown version 404', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    const before = await w.snapshot();
    for (const text of ['0', '01', '-1', '1.5', 'abc', '1234567', '2%3Bselect%201']) {
      const res = await w.send('SA1', 'get', versionOf(CODE, text));
      expect(res.status, text).toBe(400);
      expectError(res, 400, 'bad_request');
    }
    for (const [code, version] of [
      [CODE, 7],
      ['kp_si_2023', 2],
    ] as const) {
      const res = await w.send('SA1', 'get', versionOf(code, version));
      expect(res.status, `${code} ${String(version)}`).toBe(404);
      expectError(res, 404, 'version_not_found');
      expect(res.text).not.toContain('contentHash');
    }
    await w.nothingChanged(before);
    expect(await w.auditEvents('drive_config.version_read')).toHaveLength(0);
  });

  it('TC-R1-29-26 the compare groups the changes', async () => {
    const w = world();
    await w.g1();
    const first = await w.send('PA1', 'get', compareOf(CODE, 'from=1&to=2'));
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body).toStrictEqual({
      driveCode: CODE,
      from: 1,
      to: 2,
      identical: false,
      sections: { dates: DATES_1_2, eligibility: [], form: [], fees: FEES_1_2, other: [] },
    });
    const second = await w.send('PA1', 'get', compareOf(CODE, 'from=1&to=3'));
    expect(second.status).toBe(200);
    expect(second.body).toStrictEqual({
      driveCode: CODE,
      from: 1,
      to: 3,
      identical: false,
      sections: { dates: DATES_1_2, eligibility: [], form: [], fees: FEES_1_2, other: OTHER_1_3 },
    });
    for (const res of [first, second]) {
      const sections = (res.body as { sections: Record<string, Change[]> }).sections;
      const paths = Object.values(sections).flatMap((list) => list.map((change) => change.path));
      expect(paths).not.toContain('version');
      expect(paths).not.toContain('rules.version');
    }
  });

  it('TC-R1-29-29 compare errors', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    const before = await w.snapshot();
    const cases: [string, string, number, string][] = [
      ['a', compareOf(CODE, 'from=2&to=2'), 422, 'same_version'],
      ['b', compareOf(CODE, 'from=1&to=7'), 404, 'version_not_found'],
      ['c', compareOf('kp_si_2023', 'from=1&to=2'), 404, 'version_not_found'],
      ['d', compareOf(CODE, 'from=1'), 400, 'bad_request'],
      ['e', compareOf(CODE, 'from=0&to=2'), 400, 'bad_request'],
      ['f', compareOf(CODE, 'from=1&to=2&drive=wbp_si_2024'), 400, 'bad_request'],
      ['g', compareOf(CODE, 'from=1&to=2&to=3'), 400, 'bad_request'],
      ['h', compareOf(CODE, 'from=1%20or%201=1&to=2'), 400, 'bad_request'],
      ['i', compareOf('zz99', 'from=1&to=2'), 404, 'drive_not_found'],
    ];
    for (const [label, path, status, error] of cases) {
      const res = await w.send('SA1', 'get', path);
      expect(res.status, label).toBe(status);
      expectError(res, status, error);
      expect(res.text, label).not.toContain('closesAt');
    }
    await w.nothingChanged(before);
  });

  it('TC-R1-29-30 both directions, and no change', async () => {
    const w = world();
    await w.g1();
    await w.recordEdited(CODE, 4, () => undefined);
    const back = await w.send('SA1', 'get', compareOf(CODE, 'from=2&to=1'));
    expect(back.status).toBe(200);
    expect(back.body).toStrictEqual({
      driveCode: CODE,
      from: 2,
      to: 1,
      identical: false,
      sections: {
        dates: swapped(DATES_1_2),
        eligibility: [],
        form: [],
        fees: swapped(FEES_1_2),
        other: [],
      },
    });
    const same = await w.send('SA1', 'get', compareOf(CODE, 'from=1&to=4'));
    expect(same.status).toBe(200);
    expect(same.body).toStrictEqual({
      driveCode: CODE,
      from: 1,
      to: 4,
      identical: true,
      sections: { dates: [], eligibility: [], form: [], fees: [], other: [] },
    });
  });

  it('TC-R1-29-32 a compare writes 1 audit event', async () => {
    const w = world();
    await w.g1();
    await w.cookie('PA1');
    const before = await w.auditCounts();
    const res = await w.send('PA1', 'get', compareOf(CODE, 'from=1&to=2'));
    expect(res.status).toBe(200);
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    expect(after.change - before.change).toBe(0);
    const events = await w.auditEvents('drive_config.compared');
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({ object_type: 'drive_config', object_id: `${CODE}/1..2` });
    expectActor(event, w.account('PA1').account, IPA, res);
  });

  it('TC-R1-29-87 the drive list for the console', async () => {
    const w = world();
    await w.g2();
    for (const name of ['SA1', 'PA1'] as const) {
      await w.cookie(name);
      const before = await w.auditCounts();
      const res = await w.send(name, 'get', DRIVES);
      expect(res.status, name).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const drives = (res.body as { drives: Record<string, unknown>[] }).drives;
      expect(Object.keys(res.body as object)).toEqual(['drives']);
      expect(drives.map((drive) => drive.driveCode)).toEqual(ALL_CODES);
      for (const drive of drives) {
        expect(Object.keys(drive).sort()).toEqual([
          'driveCode',
          'driveState',
          'inProgress',
          'latestVersion',
          'names',
          'publishedVersion',
        ]);
      }
      const byCode = (code: string): Record<string, unknown> | undefined =>
        drives.find((drive) => drive.driveCode === code);
      expect(byCode(CODE)).toMatchObject({
        driveState: 'ready',
        names: { en: NAME_EN },
        publishedVersion: 1,
        inProgress: { version: 2, state: 'approved' },
        latestVersion: 3,
      });
      expect(byCode('wbp_si_2024')).toMatchObject({ publishedVersion: null, inProgress: null });
      expect(byCode('t_empty')).toMatchObject({
        driveState: 'ready',
        names: null,
        latestVersion: null,
      });
      const after = await w.auditCounts();
      expect(after.event - before.event, name).toBe(1);
      expect(after.change - before.change, name).toBe(0);
      const events = await w.auditEvents('drive_config.drives_read');
      expectActor(events[events.length - 1] as Row, w.account(name).account, IPA, res);
    }
    expect(await w.auditEvents('drive_config.drives_read')).toHaveLength(2);

    for (const name of ['PU1', 'VO1', 'SN', 'SM'] as const) await w.cookie(name);
    const before = await w.auditCounts();
    const refused: [string, request.Response, number, string][] = [
      ['PU1', await w.send('PU1', 'get', DRIVES), 403, 'forbidden'],
      ['VO1', await w.send('VO1', 'get', DRIVES), 401, 'unauthorized'],
      ['none', await w.send(null, 'get', DRIVES), 401, 'unauthorized'],
      ['SN', await w.send('SN', 'get', DRIVES), 401, 'unauthorized'],
      ['SM', await w.send('SM', 'get', DRIVES), 403, 'password_change_required'],
      ['query', await w.send('SA1', 'get', `${DRIVES}?x=1`), 400, 'bad_request'],
    ];
    for (const [label, res, status, error] of refused) {
      expect(res.status, label).toBe(status);
      expectError(res, status, error);
      for (const code of ALL_CODES) expect(res.text, label).not.toContain(code);
    }
    expect(await w.auditCounts()).toStrictEqual(before);
  });
});
