// The checks of the recorder (R1-108, tasks T1 and T4 of the security design): it trusts no value of
// the API. A request that a person sent, or that the login prb_admin wrote directly with correct
// hashes, is refused with a fixed code, and the draft is open again.
import { canonicalText, encodeUtf8 } from '@prb/drives';
import type { Json } from '@prb/drives';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recordDriveConfig } from '../src/index.js';
import { draftBasic } from '../src/draft-entry.js';
import type { DraftRow } from '../src/draft-entry.js';
import { RecorderRefused } from '../src/recorder-entry.js';
import { fullFee, objectOf, post, posts } from './support/draft.js';
import { NEW_CODE, hashOf, names, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';
import { ACTOR, REASON } from './support/record.js';
import {
  SEND_REASON,
  checkOf,
  directRequest,
  directTexts,
  expectRefused,
  recorderEvents,
  recorderUrl,
  requestRow,
  sent,
  sentDraft,
  testRecorder,
  versionRows,
} from './support/recorder.js';
import type { DirectTexts, TestRecorder } from './support/recorder.js';
import { CODE, REPO_DRIVES_ROOT, configPath } from './support/trees.js';
import type { JsonObject } from './support/trees.js';

let w: DraftWorld;
let recorder: TestRecorder;

beforeAll(async () => {
  w = await startDraftWorld();
}, 600_000);

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.clean();
  await w.setDrive(NEW_CODE, 'ready');
  recorder = await testRecorder(w);
});

afterEach(async () => {
  await recorder.close();
});

interface Candidate extends JsonObject {
  id: string;
  note: string;
  values: JsonObject;
  expected: JsonObject;
}

function at<T>(list: readonly T[], index: number): T {
  const entry = list[index];
  if (entry === undefined) {
    throw new Error(`no entry ${String(index)}`);
  }
  return entry;
}

/** The texts of a new drive with an edit of the configuration. */
function withConfig(edit: (config: JsonObject) => void, texts = directTexts(w, NEW_CODE, 1)) {
  const config = objectOf(texts.config);
  edit(config);
  return { ...texts, config: canonicalText(config as Json) };
}

/** The texts of a new drive with an edit of the candidate file. */
function withCandidates(edit: (list: Candidate[], root: JsonObject) => void): DirectTexts {
  const texts = directTexts(w, NEW_CODE, 1);
  const root = objectOf(texts.candidates);
  edit(root.candidates as Candidate[], root);
  return { ...texts, candidates: `${JSON.stringify(root, null, 2)}\n` };
}

type Rules = JsonObject & {
  eligibility: { rules: { check: { values: string[] } }[] };
  form: { fields: { id: string; label: { en: string } }[] };
  fee: { rows: { when: { values: string[] } }[] };
};
const rulesOf = (config: JsonObject) => config.rules as Rules;

/** A request that passes the check of the page is refused, because the source is not the same. */
async function refusedOutside(texts: DirectTexts): Promise<void> {
  expect(checkOf(w, texts)).toBe('passed');
  await expectRefused(w, recorder, await directRequest(w, texts), 'not_editable_changed');
}

describe('the hashes and the test candidates', () => {
  it('TC-R1-108-75 (1) a draft text that the migration login changed after the send', async () => {
    const { draft, requestId } = await sentDraft(w);
    const config = objectOf(draft.config);
    config.advertisementNo = 'CHANGED/2027';
    await w.superuser(async (client) => {
      await client.query('set role prb_owner');
      await client.query("select set_config('prb.actor_id', $1, false)", [w.sa1]);
      await client.query(
        'update drive_config_draft set config = $2, updated_by = $3 where id = $1',
        [draft.id, canonicalText(config as Json), w.sa1],
      );
    });
    const changed = await w.draftOf(draft.id);
    expect(changed.config).not.toBe(draft.config);
    await expectRefused(w, recorder, { draft: changed, requestId }, 'content_changed');
  });

  it.each(['candidates', 'open_points'] as const)(
    'TC-R1-108-75 (1, %s) a text of the test set that changed after the send',
    async (column) => {
      const request = await sentDraft(w);
      await w.forced((client) =>
        column === 'candidates'
          ? client.query(
              "update drive_config_draft_test_set set candidates = candidates || ' ' where draft_id = $1",
              [request.draft.id],
            )
          : client.query(
              'update drive_config_draft_test_set set open_points = null where draft_id = $1',
              [request.draft.id],
            ),
      );
      await expectRefused(w, recorder, request, 'content_changed');
    },
  );

  it('TC-R1-108-75 (2) a direct request for a draft with failing test candidates', async () => {
    const texts = directTexts(w, NEW_CODE, 1);
    const config = objectOf(texts.config);
    const rows = (config.rules as { fee: { rows: { id: string; applicationFee: number }[] } }).fee
      .rows;
    for (const row of rows) {
      row.applicationFee += 1000;
    }
    const failing = { ...texts, config: canonicalText(config as Json) };
    expect(checkOf(w, failing)).toBe('failed');
    await expectRefused(w, recorder, await directRequest(w, failing), 'test_candidates_failed');
    const databases = await w.superuser((client) =>
      client.query("select 1 from pg_database where datname = 'prb_drive_kp_cons_2027'"),
    );
    expect(databases.rows).toEqual([]);
  });

  it('TC-R1-108-75 (loader) a direct request for a configuration that the loader refuses', async () => {
    const wrong = withConfig((config) => {
      config.closesAt = config.opensAt;
    });
    expect(checkOf(w, wrong)).toBe('invalid_config');
    await expectRefused(w, recorder, await directRequest(w, wrong), 'invalid_config');
  });

  it('TC-R1-108-75 (draft) a request whose draft is not sent changes only the request', async () => {
    const { draft, requestId } = await sentDraft(w);
    await w.forced((client) =>
      client.query("update drive_config_draft set state = 'discarded' where id = $1", [draft.id]),
    );
    const before = await w.draftOf(draft.id);
    expect(await recorder.runOnce()).toMatchObject({ state: 'refused', code: 'draft_not_sent' });
    expect(await requestRow(w, requestId)).toMatchObject({ result_code: 'draft_not_sent' });
    expect(await w.draftOf(draft.id)).toStrictEqual(before);
    expect((await versionRows(w)).versions).toEqual([]);

    // Another revision: the draft is not the one of the request, also when it is `sent`.
    const other = await sentDraft(w, undefined, 'kp_a_2027');
    await w.forced((client) =>
      client.query('update drive_config_draft set revision = 7 where id = $1', [other.draft.id]),
    );
    expect(await recorder.runOnce()).toMatchObject({ state: 'refused', code: 'draft_not_sent' });
    expect(await w.draftOf(other.draft.id)).toMatchObject({ state: 'sent', revision: 7 });
  });

  it('TC-R1-108-75 (size, set) a text above the limit, and a draft with no test set', async () => {
    const large = await sentDraft(w);
    await w.superuser(async (client) => {
      await client.query('begin');
      await client.query('set local session_replication_role = replica');
      await client.query(
        'alter table drive_config_draft_test_set drop constraint drive_config_draft_test_set_open_points_check',
      );
      await client.query(
        "update drive_config_draft_test_set set open_points = repeat('x', 1048577) where draft_id = $1",
        [large.draft.id],
      );
      await client.query('commit');
    });
    await expectRefused(w, recorder, large, 'content_too_large');
    await w.clean();
    await w.superuser((client) =>
      client.query(
        'alter table drive_config_draft_test_set add constraint drive_config_draft_test_set_open_points_check check (open_points is null or octet_length(open_points) <= 1048576)',
      ),
    );

    const none = await sentDraft(w);
    await w.forced((client) =>
      client.query('delete from drive_config_draft_test_set where draft_id = $1', [none.draft.id]),
    );
    await expectRefused(w, recorder, none, 'test_candidates_missing');
  });
});

describe('only changes of the editor', () => {
  it('TC-R1-108-92 (1) an eligibility rule', async () => {
    await refusedOutside(
      withConfig((config) => {
        // The rule `ews_ur` then permits 1 more category. No test candidate finds it.
        at(rulesOf(config).eligibility.rules, 2).check.values.push('O');
      }),
    );
  });

  it('TC-R1-108-92 (2) a form field', async () => {
    await refusedOutside(
      withConfig((config) => {
        at(rulesOf(config).form.fields, 0).label.en = 'Date of birth (changed)';
      }),
    );
  });

  it('TC-R1-108-92 (3) the rule of a fee row', async () => {
    await refusedOutside(
      withConfig((config) => {
        at(rulesOf(config).fee.rows, 1).when.values.reverse();
      }),
    );
  });

  it('TC-R1-108-92 (4) an input value of a test candidate', async () => {
    await refusedOutside(
      withCandidates((list) => {
        at(list, 0).values.class_x_year = 2014;
      }),
    );
  });

  it('TC-R1-108-92 (5) the hash of the source version', async () => {
    const request = await sentDraft(w);
    await w.forced((client) =>
      client.query('update drive_config_draft set source_content_hash = $2 where id = $1', [
        request.draft.id,
        'a'.repeat(64),
      ]),
    );
    await expectRefused(
      w,
      recorder,
      { ...request, draft: await w.draftOf(request.draft.id) },
      'not_editable_changed',
    );
  });

  it('TC-R1-108-92 (5, version) a source with no version row or no test set', async () => {
    const direct = directTexts(w, NEW_CODE, 1);
    const missing = await sentDraft(w);
    await w.forced((client) =>
      client.query('update drive_config_draft set source_version = 9 where id = $1', [
        missing.draft.id,
      ]),
    );
    expect(await recorder.runOnce()).toMatchObject({
      requestId: missing.requestId,
      state: 'refused',
      code: 'not_editable_changed',
    });
    expect((await versionRows(w)).versions).toEqual([]);
    await w.clean();
    await w.addVersion(CODE, 2);
    const noSet = { ...direct, source: { ...direct.source, version: 2 } };
    await expectRefused(w, recorder, await directRequest(w, noSet), 'not_editable_changed');
  });

  it('TC-R1-108-92 (6) version 2 of a drive with a source of another drive', async () => {
    await w.addVersion(NEW_CODE, 1);
    const texts = directTexts(w, NEW_CODE, 2);
    expect(checkOf(w, texts)).toBe('passed');
    await expectRefused(w, recorder, await directRequest(w, texts), 'not_editable_changed');
  });

  it('TC-R1-108-92 (good) a draft with only changes of the editor is recorded', async () => {
    const { draft, requestId } = await sentDraft(w, async (start) => {
      const named = await w.saved(start, names('KP Constable 2027'));
      return w.saved(named, {
        part: 'dates',
        opensAt: '2024-03-02T00:00:01+05:30',
        closesAt: '2024-03-30T23:59:59+05:30',
        ageReferenceDate: '2024-01-01',
      });
    });
    expect(await recorder.runOnce()).toStrictEqual({
      kind: 'done',
      requestId,
      state: 'recorded',
      code: null,
    });
    const { versions } = await versionRows(w);
    expect(versions).toStrictEqual([{ drive_code: NEW_CODE, version: 1, content: draft.config }]);
  });

  it('TC-R1-108-114 (1) the parts of the edit window that the source does not have', async () => {
    for (const part of [
      { fields: ['class_x_year'] },
      { categoryChanges: [{ from: 'G', to: 'A' }] },
    ]) {
      const texts = withConfig((config) => {
        Object.assign(config.editWindow as JsonObject, part);
      });
      await expectRefused(w, recorder, await directRequest(w, texts), 'not_editable_changed');
      await w.clean();
      await w.setDrive(NEW_CODE, 'ready');
    }
  });

  it('TC-R1-108-114 (2) the open points', async () => {
    const texts = directTexts(w, NEW_CODE, 1);
    const points = JSON.parse(texts.openPoints ?? '') as JsonObject;
    points.changed = true;
    await expectRefused(
      w,
      recorder,
      await directRequest(w, { ...texts, openPoints: JSON.stringify(points) }),
      'not_editable_changed',
    );
  });

  it.each<[string, (list: Candidate[]) => void]>([
    ['(3) a candidate is removed', (list) => void list.splice(5, 1)],
    ['(4) the order of 2 candidates', (list) => list.splice(0, 2, at(list, 1), at(list, 0))],
    ['(5) a note', (list) => (at(list, 0).note = 'Another note')],
    [
      '(5) the result of the legacy system',
      (list) => {
        const entry = list.find((candidate) => 'legacy' in candidate);
        delete entry?.legacy;
        delete entry?.openPoint;
      },
    ],
    [
      '(6) an expected key that is not a fee amount',
      (list) => delete at(list, 0).expected.requiredDocuments,
    ],
  ])('TC-R1-108-114 %s', async (_name, edit) => {
    const texts = withCandidates(edit);
    expect(texts.candidates).not.toBe(directTexts(w, NEW_CODE, 1).candidates);
    await expectRefused(w, recorder, await directRequest(w, texts), 'not_editable_changed');
  });
});

describe('a version that exists', () => {
  it('TC-R1-108-93 (1) a version with no test set gets none from the recorder', async () => {
    const request = await sentDraft(w, undefined, CODE);
    const { draft } = request;
    const files = await w.filesOf(draft.id);
    await w.superuser((client) =>
      client.query(
        'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 2, $2, $3, $4)',
        [CODE, hashOf(draft.config), draft.config, `${CODE}.v2`],
      ),
    );
    await expectRefused(w, recorder, request, 'version_conflict');

    // The command can still add the set.
    const result = await recordDriveConfig({
      files: {
        configPath: configPath(REPO_DRIVES_ROOT, CODE, 2),
        config: encodeUtf8(draft.config),
        candidates: encodeUtf8(files.candidates),
        openPoints: files.openPoints === null ? null : encodeUtf8(files.openPoints),
      },
      actor: ACTOR,
      reason: REASON,
      url: w.migratorUrl,
    });
    expect(result).toMatchObject({ ok: true, recorded: false });
    expect((await versionRows(w)).sets).toMatchObject([{ candidates: files.candidates }]);
  });

  it.each(['candidates', 'open_points'] as const)(
    'TC-R1-108-93 (2, %s) a version with another test set',
    async (column) => {
      const request = await sentDraft(w, undefined, CODE);
      const { draft } = request;
      const { candidates, openPoints } = await w.filesOf(draft.id);
      await w.superuser(async (client) => {
        await client.query(
          'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 2, $2, $3, $4)',
          [CODE, hashOf(draft.config), draft.config, `${CODE}.v2`],
        );
        await client.query(
          'insert into drive_config_test_set (drive_code, version, candidates, open_points) values ($1, 2, $2, $3)',
          [
            CODE,
            column === 'candidates' ? `${candidates} ` : candidates,
            column === 'open_points' ? null : openPoints,
          ],
        );
      });
      await expectRefused(w, recorder, request, 'version_conflict');
    },
  );
});

describe('the sender', () => {
  /** The SQLSTATE of a direct request row for an open draft. */
  function insertState(draft: DraftRow, requestedBy: string, role: 'super_admin' | 'prb_admin') {
    return w.superuser(async (client) => {
      const { candidates, openPoints } = await w.filesOf(draft.id);
      await client.query('set session authorization prb_admin');
      await client.query(
        "select set_config('prb.actor_id', $1, false), set_config('prb.actor_role', $2, false), set_config('prb.ip', '192.0.2.7', false)",
        [w.sa1, role],
      );
      return client
        .query(
          'insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, open_points_hash, requested_by, reason) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
          [
            draft.id,
            draft.driveCode,
            draft.version,
            draft.revision,
            hashOf(draft.config),
            hashOf(candidates),
            hashOf(openPoints ?? ''),
            requestedBy,
            SEND_REASON,
          ],
        )
        .then(
          () => 'inserted',
          (error: unknown) => (error as { code?: string }).code,
        );
    });
  }

  it('TC-R1-108-95 (1) (2) a request for another person or with another role is not inserted', async () => {
    const draft = await w.started();
    expect(await insertState(draft, w.sa2, 'super_admin')).toBe('42501');
    expect(await insertState(draft, w.sa1, 'prb_admin')).toBe('42501');
    expect(await insertState(draft, w.sa1, 'super_admin')).toBe('inserted');
  });

  it.each([
    ['the account is disabled', 'super_admin', 'disabled'],
    ['the role is prb_admin', 'prb_admin', 'active'],
  ])('TC-R1-108-95 (3) %s before the run', async (_name, role, status) => {
    const request = await sentDraft(w);
    const account = (newRole: string, newStatus: string) =>
      w.forced((client) =>
        client.query('update staff_account set role = $2, status = $3 where id = $1', [
          w.sa1,
          newRole,
          newStatus,
        ]),
      );
    await account(role, status);
    try {
      await expectRefused(w, recorder, request, 'requester_not_allowed');
    } finally {
      await account('super_admin', 'active');
    }
  });

  it('TC-R1-108-95 (reason) a reason that the command does not accept', async () => {
    const request = await sentDraft(w);
    await w.forced((client) =>
      client.query("update drive_config_record_request set reason = ' ' where id = $1", [
        request.requestId,
      ]),
    );
    await expectRefused(w, recorder, request, 'requester_not_allowed');
  });

  it('TC-R1-108-95 (good) the events have the sender and the request, and the rows the login', async () => {
    const { draft, requestId } = await sent(w, await w.started(), w.sa2);
    expect(await recorder.runOnce()).toMatchObject({ state: 'recorded' });
    const contentHash = hashOf(draft.config);
    const common = {
      actor_id: w.sa2,
      actor_role: 'system',
      request_id: requestId,
      db_user: 'prb_recorder',
    };
    expect(await recorderEvents(w, requestId)).toStrictEqual([
      {
        ...common,
        action: 'drive_config.recorded',
        object_id: `${NEW_CODE}/1`,
        new_value: { driveCode: NEW_CODE, version: 1, contentHash },
        reason: SEND_REASON,
      },
      {
        ...common,
        action: 'drive_config_draft.recorded',
        object_id: draft.id,
        new_value: {
          driveCode: NEW_CODE,
          version: 1,
          sourceDrive: CODE,
          sourceVersion: 1,
          resultCode: null,
        },
        reason: null,
      },
    ]);

    // R19: the row of the claim has no event. Each row of a version or of a draft has 1 event of the
    // same transaction, with the request ID.
    const rows = await w.superuser(async (client) => {
      const result = await client.query<Record<string, unknown>>(
        "select c.table_name, c.actor_id, (select count(*)::int from audit_event e where e.txid = c.txid and e.request_id = $1) as events from audit_change c where c.db_user = 'prb_recorder' and c.table_name <> 'drive_config_alert' and c.id > (select max(id) from audit_change where db_user = 'prb_admin' and table_name = 'drive_config_record_request') order by c.id",
        [requestId],
      );
      return result.rows;
    });
    expect(rows).toStrictEqual([
      { table_name: 'drive_config_record_request', actor_id: null, events: 0 },
      { table_name: 'drive_config_version', actor_id: null, events: 1 },
      { table_name: 'drive_config_test_set', actor_id: null, events: 1 },
      { table_name: 'drive_config_record_request', actor_id: null, events: 1 },
      { table_name: 'drive_config_draft', actor_id: null, events: 1 },
    ]);
  });
});

describe('the login and the settings', () => {
  it('TC-R1-108-97 a reserved drive code', async () => {
    await w.setDrive('efr_rifleman_2027', 'ready');
    const request = await sentDraft(w, undefined, 'efr_rifleman_2027');
    await expectRefused(w, recorder, request, 'drive_code_reserved');
  });

  it('TC-R1-108-97 (login) the login cannot read the audit log', async () => {
    const states = await w.superuser(async (client) => {
      await client.query('set session authorization prb_recorder');
      const found: unknown[] = [];
      for (const table of ['audit_event', 'audit_change'] as const) {
        const query =
          table === 'audit_event'
            ? client.query('select 1 from audit_event limit 1')
            : client.query('select 1 from audit_change limit 1');
        found.push(
          await query.then(
            () => 'read',
            (error: unknown) => (error as { code?: string }).code,
          ),
        );
      }
      return found;
    });
    expect(states).toEqual(['42501', '42501']);
  });

  it('TC-R1-108-97 (settings) an empty list of reserved codes writes 1 warning line', async () => {
    const line = { event: 'recorder_no_reserved_codes', level: 'warn' };
    expect(recorder.lines).toEqual([]);
    const empty = await testRecorder(w, { reserved: [] });
    try {
      expect(empty.lines).toStrictEqual([line]);
      // The code is not refused then.
      await sentDraft(w, undefined, 'efr_rifleman_2027');
      expect(await empty.runOnce()).toMatchObject({ code: 'drive_not_found' });
    } finally {
      await empty.close();
    }
  });

  it('TC-R1-108-97 (start) only the login prb_recorder can start', async () => {
    const urls = [w.migratorUrl, recorderUrl(w).replace('prb_recorder', 'prb_admin')];
    // The password of another login is wrong here: the database refuses the connection.
    const results = [];
    for (const url of urls) {
      results.push(await testRecorder(w, { url }).catch((error: unknown) => error));
    }
    expect(results[0]).toBeInstanceOf(RecorderRefused);
    expect(results.map((error) => (error as RecorderRefused).code)).toEqual([
      'not_record_login',
      'database_unavailable',
    ]);
  });
});

describe('the drive database', () => {
  it('TC-R1-108-73 (state) only a ready drive', async () => {
    for (const [state, code] of [
      ['creating', 'drive_not_ready'],
      ['failed', 'drive_not_ready'],
    ] as const) {
      await w.clean();
      await w.setDrive(NEW_CODE, state);
      await expectRefused(w, recorder, await sentDraft(w), code);
    }
  });

  it('TC-R1-108-79 (gap) a version that is not the next one has the expected version', async () => {
    const request = await sentDraft(w, undefined, CODE);
    await w.forced(async (client) => {
      const { id } = request.draft;
      const { config, candidates } = directTexts(w, CODE, 4);
      await client.query('update drive_config_draft set version = 4, config = $2 where id = $1', [
        id,
        config,
      ]);
      await client.query(
        'update drive_config_draft_test_set set candidates = $2 where draft_id = $1',
        [id, candidates],
      );
      await client.query(
        'update drive_config_record_request set version = 4, content_hash = $2, candidates_hash = $3 where id = $1',
        [request.requestId, hashOf(config), hashOf(candidates)],
      );
    });
    const draft = await w.draftOf(request.draft.id);
    await expectRefused(w, recorder, { ...request, draft }, 'version_gap');
    expect(await requestRow(w, request.requestId)).toMatchObject({ expected_version: 2 });
  });
});

describe('the loader and the values of the editor', () => {
  it('TC-R1-108-92 (values) a permitted path with a wrong value is found by the loader or the candidates', async () => {
    const draft = await w.started();
    const failed = await w.saved(draft, fullFee(draftBasic(draft.config), 16000));
    const direct = (row: DraftRow): DirectTexts => ({
      ...directTexts(w, NEW_CODE, 1),
      config: row.config,
    });
    const invalid = await w.saved(failed, posts(post(null, 'si', -1)));
    await w.forced((client) =>
      client.query("update drive_config_draft set state = 'discarded' where id = $1", [draft.id]),
    );
    await expectRefused(
      w,
      recorder,
      await directRequest(w, direct(failed)),
      'test_candidates_failed',
    );
    await w.forced((client) => client.query("update drive_config_draft set state = 'discarded'"));
    await expectRefused(w, recorder, await directRequest(w, direct(invalid)), 'invalid_config');
  });
});
