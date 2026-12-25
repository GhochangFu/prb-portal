// The job `confirmation` (R1-17 Task 8) on a real PostgreSQL, with a fake notifier, and for
// TC-R1-17-43 and TC-R1-17-44 with the real notifier on a BullMQ queue of an own Redis.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openAuditDatabases } from '@prb/audit';
import { loadDriveConfigText } from '@prb/drives';
import { NotifyError, createTemplateRenderer, type EnqueueInput, type Notifier } from '@prb/notify';
import { auditCounts } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import {
  confirmationJobId,
  runConfirmation,
  type ConfirmationJobDeps,
} from '../src/jobs/confirmation-job.js';
import { DocumentJobError } from '../src/jobs/errors.js';
import { readConfirmationTodo } from '../src/jobs/rows.js';
import { A10, A11, SEED_DRIVE_FILE } from '../src/test-support/seed.js';
import {
  DATABASE,
  DRIVE,
  useDocumentsWorld,
  useNotificationQueue,
  type DocumentsWorld,
} from './support/world.js';

const world = useDocumentsWorld();
const queueWorld = useNotificationQueue();

const ALLOWED_LOG_FIELDS = new Set([
  'event',
  'driveCode',
  'applicationId',
  'jobId',
  'templateCode',
  'templateVersion',
  'language',
  'errorCode',
  'errorName',
  'reason',
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function driveNames(): { en: string; bn: string } {
  const loaded = loadDriveConfigText(readFileSync(SEED_DRIVE_FILE, 'utf8'));
  if (!loaded.ok) throw new Error('the seed drive does not load');
  return loaded.facts.names;
}

interface FakeNotifier extends Notifier {
  inputs: EnqueueInput[];
  /** The next enqueue throws this error. */
  failNext?: Error | undefined;
}

function fakeNotifier(): FakeNotifier {
  const fake: FakeNotifier = {
    inputs: [],
    enqueue(input) {
      const error = fake.failNext;
      if (error !== undefined) {
        fake.failNext = undefined;
        return Promise.reject(error);
      }
      fake.inputs.push(input);
      return Promise.resolve({ jobId: input.jobId ?? '' });
    },
  };
  return fake;
}

function setup(
  w: DocumentsWorld,
  extra: Partial<ConfirmationJobDeps> = {},
): { deps: ConfirmationJobDeps; notifier: FakeNotifier } {
  const notifier = fakeNotifier();
  return {
    notifier,
    deps: {
      centralDatabaseUrl: w.audit.appUrl,
      notifier,
      logger: w.logger,
      ...extra,
    },
  };
}

function job(applicationId: string, driveCode = DRIVE) {
  return { driveCode, applicationId };
}

function run(jobId = 'confirmation-drive_a-test', lastAttempt = false) {
  return { jobId, lastAttempt };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('no error');
    },
    (caught: unknown) => caught,
  );
}

async function jobErrorOf(promise: Promise<unknown>): Promise<DocumentJobError> {
  const error = await errorOf(promise);
  expect(error).toBeInstanceOf(DocumentJobError);
  return error as DocumentJobError;
}

function lines(w: DocumentsWorld, event: string) {
  return w.logs.filter((entry) => entry.fields.event === event);
}

async function todo(): Promise<string[]> {
  const databases = openAuditDatabases(world().audit.appUrl);
  try {
    const ref = (await databases.list()).find((item) => item.driveCode === DRIVE);
    if (ref === undefined) throw new Error('no drive');
    return await readConfirmationTodo(databases.open(ref), 500);
  } finally {
    await databases.close();
  }
}

describe('runConfirmation', () => {
  it('TC-R1-17-39 a complete application gets 1 SMS job and 1 e-mail job', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const { deps, notifier } = setup(w);
    await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
      status: 'queued',
    });
    const smsId = confirmationJobId(DRIVE, applicationId, 'sms');
    const emailId = confirmationJobId(DRIVE, applicationId, 'email');
    expect(notifier.inputs).toEqual([
      {
        templateCode: 'application_complete_sms_en',
        channel: 'sms',
        recipient: '9876610001',
        variables: { applicationNo: 'WC24000001' },
        purpose: 'application_confirmation',
        jobId: smsId,
      },
      {
        templateCode: 'application_complete_email_en',
        channel: 'email',
        recipient: 'ananya@example.test',
        variables: { applicationNo: 'WC24000001', driveName: driveNames().en },
        purpose: 'application_confirmation',
        jobId: emailId,
      },
    ]);
    const rows = await w.messages(applicationId);
    expect(rows).toMatchObject([
      {
        kind: 'confirmation',
        channel: 'sms',
        state: 'queued',
        template_code: 'application_complete_sms_en',
        job_id: smsId,
      },
      {
        kind: 'confirmation',
        channel: 'email',
        state: 'queued',
        template_code: 'application_complete_email_en',
        job_id: emailId,
      },
    ]);
    expect(lines(w, 'confirmation_queued')).toHaveLength(1);
  });

  it('TC-R1-116-41 (confirmation) a staff lock of the account does not stop the messages', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const staffId = randomUUID();
    await w.sql('prb_central', async (c) => {
      await c.query(
        "insert into public.staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', 'super_admin', 'active', '$argon2id$v=19$m=19456,t=2,p=1$AAAA$AAAA', false, now(), now())",
        [staffId, `${staffId}@prb.example.test`],
      );
      return c.query(
        "update public.candidate_account set staff_locked_at = now(), staff_locked_by = $1, staff_lock_reason = 'Taken over', staff_access_ended_at = now()",
        [staffId],
      );
    });
    const { deps, notifier } = setup(w);
    await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
      status: 'queued',
    });
    expect(notifier.inputs.map(({ recipient }) => recipient)).toEqual([
      '9876610001',
      'ananya@example.test',
    ]);
  });

  it('TC-R1-17-40 an application that is not complete gets no message', async () => {
    const w = world();
    const ids: string[] = [];
    for (const [index, value] of (['pending', 'failed', 'refunded', null] as const).entries()) {
      const number = String(index).padStart(2, '0');
      const { applicationId } = await w.seed({
        candidate: {
          applicationNo: `WC240200${number}`,
          mobile: `98766300${number}`,
          email: `p${number}@example.test`,
        },
      });
      await w.setPayment(applicationId, value);
      ids.push(applicationId);
    }
    const { deps, notifier } = setup(w);
    for (const id of ids) {
      await expect(runConfirmation(deps, job(id), run())).resolves.toEqual({
        status: 'not_complete',
      });
      expect(await w.messages(id)).toEqual([]);
    }
    expect(notifier.inputs).toEqual([]);
    expect(await todo()).toEqual([]);
    expect(lines(w, 'confirmation_skipped').map((entry) => entry.fields.reason)).toEqual([
      'not_complete',
      'not_complete',
      'not_complete',
      'not_complete',
    ]);

    const first = ids[0] ?? '';
    await w.setPayment(first, 'paid');
    expect(await todo()).toEqual([first]);
    await expect(runConfirmation(deps, job(first), run())).resolves.toEqual({ status: 'queued' });
    expect(notifier.inputs).toHaveLength(2);
  });

  it('TC-R1-17-41 the job reads the row at run time', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    await w.setPayment(applicationId, 'pending');
    const { deps, notifier } = setup(w);
    await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
      status: 'not_complete',
    });
    expect(notifier.inputs).toEqual([]);
    expect(await w.messages(applicationId)).toEqual([]);
  });

  it('TC-R1-17-42 a second run sends nothing', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const { deps, notifier } = setup(w);
    await runConfirmation(deps, job(applicationId), run());
    const events = await w.events('application.confirmation');
    expect(events).toHaveLength(1);
    for (let index = 0; index < 2; index += 1) {
      await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
        status: 'exists',
      });
    }
    expect(notifier.inputs).toHaveLength(2);
    expect(await w.messages(applicationId)).toHaveLength(2);
    expect(await w.events('application.confirmation')).toEqual(events);
    expect(await todo()).toEqual([]);
    expect(lines(w, 'confirmation_exists')).toHaveLength(2);
  });

  it('TC-R1-17-43 2 runs at the same time give 1 job for each channel', async () => {
    const w = world();
    const q = queueWorld();
    const deps: ConfirmationJobDeps = {
      centralDatabaseUrl: w.audit.appUrl,
      notifier: q.notifier,
      logger: w.logger,
    };
    const expected: string[] = [];
    for (let round = 0; round < 20; round += 1) {
      const number = String(round).padStart(2, '0');
      const { applicationId } = await w.seed({
        paymentState: 'not_required',
        candidate: {
          applicationNo: `WC240300${number}`,
          mobile: `98766400${number}`,
          email: `q${number}@example.test`,
        },
      });
      const results = await Promise.all([
        runConfirmation(deps, job(applicationId), run(`a-${number}`)),
        runConfirmation(deps, job(applicationId), run(`b-${number}`)),
      ]);
      const statuses = results.map((result) => result.status).sort();
      expect(['exists,queued', 'queued,queued']).toContain(statuses.join(','));
      expected.push(
        confirmationJobId(DRIVE, applicationId, 'sms'),
        confirmationJobId(DRIVE, applicationId, 'email'),
      );
      expect(await q.jobIds()).toEqual([...expected].sort());
      expect(await w.messages(applicationId)).toHaveLength(2);
    }
    expect(await w.events('application.confirmation_queued')).toHaveLength(20);
    expect(JSON.stringify(w.logs)).not.toMatch(/\b23505\b/);
    expect(w.logs.filter((entry) => entry.level !== 'info')).toEqual([]);
    // 2 notification workers send the 40 jobs: exactly 1 SMS and 1 e-mail for each application,
    // and no job in the failed set (gate finding F9).
    const sent = await q.sendAll(w.audit.appUrl, 2);
    expect(sent.failed).toBe(0);
    expect(sent.completed).toBe(40);
    const mobiles = sent.sms.map((message) => message.to).sort();
    const emails = sent.email.map((message) => message.to).sort();
    expect(mobiles).toEqual(
      Array.from({ length: 20 }, (_, round) => `+91987664${String(round).padStart(4, '0')}`).sort(),
    );
    expect(emails).toEqual(
      Array.from(
        { length: 20 },
        (_, round) => `q${String(round).padStart(2, '0')}@example.test`,
      ).sort(),
    );
  });

  it('TC-R1-17-44 a stop between 2 steps does not send 2 times', async () => {
    const w = world();
    const q = queueWorld();
    const stops = ['sms', 'email', 'insert'] as const;
    const expected: string[] = [];
    for (const [index, stop] of stops.entries()) {
      const number = String(index).padStart(2, '0');
      const { applicationId } = await w.seed({
        paymentState: 'not_required',
        candidate: {
          applicationNo: `WC240400${number}`,
          mobile: `98766500${number}`,
          email: `s${number}@example.test`,
        },
      });
      let armed = true;
      const fire = (): void => {
        if (armed) {
          armed = false;
          throw new Error('stop');
        }
      };
      const deps: ConfirmationJobDeps = {
        centralDatabaseUrl: w.audit.appUrl,
        notifier: q.notifier,
        logger: w.logger,
        hooks: {
          afterEnqueue: (channel) => {
            if (channel === stop) fire();
          },
          afterInsert: () => {
            if (stop === 'insert') fire();
          },
        },
      };
      const error = await jobErrorOf(runConfirmation(deps, job(applicationId), run()));
      expect(error.code).toBe('internal_error');
      await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
        status: stop === 'insert' ? 'exists' : 'queued',
      });
      const smsId = confirmationJobId(DRIVE, applicationId, 'sms');
      const emailId = confirmationJobId(DRIVE, applicationId, 'email');
      expected.push(smsId, emailId);
      expect(await q.jobIds()).toEqual([...expected].sort());
      expect(await w.messages(applicationId)).toMatchObject([
        { channel: 'sms', state: 'queued', job_id: smsId },
        { channel: 'email', state: 'queued', job_id: emailId },
      ]);
    }
    expect(lines(w, 'confirmation_retry')).toHaveLength(3);
  });

  it('TC-R1-17-47 a candidate with no e-mail gets only the SMS', async () => {
    const w = world();
    const { applicationId } = await w.seed({ candidate: A11, paymentState: 'not_required' });
    const { deps, notifier } = setup(w);
    await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
      status: 'queued',
    });
    expect(notifier.inputs).toHaveLength(1);
    expect(notifier.inputs[0]).toMatchObject({ channel: 'sms', recipient: '9876610011' });
    expect(await w.messages(applicationId)).toMatchObject([
      { channel: 'sms', state: 'queued', job_id: confirmationJobId(DRIVE, applicationId, 'sms') },
      {
        channel: 'email',
        state: 'skipped',
        job_id: null,
        template_code: 'application_complete_email_en',
      },
    ]);
    await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
      status: 'exists',
    });
    expect(notifier.inputs).toHaveLength(1);
    expect(await todo()).toEqual([]);
  });

  it('TC-R1-17-48 the messages of a Bengali candidate are in English', async () => {
    const w = world();
    const { applicationId } = await w.seed({ candidate: A10, paymentState: 'not_required' });
    const { deps, notifier } = setup(w);
    await runConfirmation(deps, job(applicationId), run());
    expect(notifier.inputs.map((input) => input.templateCode)).toEqual([
      'application_complete_sms_en',
      'application_complete_email_en',
    ]);
    const driveName = notifier.inputs[1]?.variables.driveName ?? '';
    expect(Buffer.from(driveName, 'utf8').equals(Buffer.from(driveNames().en, 'utf8'))).toBe(true);
    expect((await w.messages(applicationId)).map((row) => row.template_code)).toEqual([
      'application_complete_sms_en',
      'application_complete_email_en',
    ]);
  });

  it('TC-R1-110-99 a Bengali candidate gets the English codes and the English drive name', async () => {
    const w = world();
    const { applicationId } = await w.seed({ candidate: A10, paymentState: 'not_required' });
    const { deps, notifier } = setup(w);
    await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
      status: 'queued',
    });
    const codes = ['application_complete_sms_en', 'application_complete_email_en'];
    expect(notifier.inputs.map((input) => input.templateCode)).toEqual(codes);
    const [sms, email] = notifier.inputs;
    if (sms === undefined || email === undefined) throw new Error('no inputs');
    expect(email.variables.driveName).toBe(driveNames().en);
    expect(email.variables.driveName).not.toMatch(/[\u0980-\u09FF]/);
    const renderer = createTemplateRenderer({ entityId: '1001000000000000001' });
    expect(renderer.renderSms(sms.templateCode, sms.variables).text).toBe(
      'Your Application form Sl.No - WC24000002 is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB',
    );
    expect(renderer.renderEmail(email.templateCode, email.variables).text).toBe(
      `Your application WC24000002 for ${driveNames().en} is complete. Log in to the WBPRB portal to download the application form.`,
    );
    expect((await w.messages(applicationId)).map((row) => row.template_code)).toEqual(codes);
    const events = await w.events('application.confirmation_queued');
    expect(events).toHaveLength(1);
    // The language is the language of the candidate; the messages are in English.
    expect(events[0]?.new_value).toEqual({
      language: 'bn',
      channels: [
        { channel: 'sms', state: 'queued', templateCode: 'application_complete_sms_en' },
        { channel: 'email', state: 'queued', templateCode: 'application_complete_email_en' },
      ],
    });
    await expect(runConfirmation(deps, job(applicationId), run())).resolves.toEqual({
      status: 'exists',
    });
    expect(notifier.inputs).toHaveLength(2);

    // An application with the 2 rows of the _bn codes from before: no change and no message.
    const before = await w.seed({
      candidate: {
        ...A10,
        applicationNo: 'WC24000012',
        mobile: '9876610012',
        email: 'rahul12@example.test',
      },
      paymentState: 'not_required',
    });
    const rows = () =>
      w.sql(DATABASE, (client) =>
        client.query(
          'select * from application_message where application_id = $1::bigint order by id',
          [before.applicationId],
        ),
      );
    await w.sql(DATABASE, (client) =>
      client.query(
        "insert into application_message (application_id, kind, edit_no, channel, state, job_id, template_code, queued_at) values ($1::bigint, 'confirmation', 0, 'sms', 'queued', $2::uuid, 'application_complete_sms_bn', now()), ($1::bigint, 'confirmation', 0, 'email', 'queued', $3::uuid, 'application_complete_email_bn', now())",
        [before.applicationId, randomUUID(), randomUUID()],
      ),
    );
    const old = await rows();
    expect(old).toHaveLength(2);
    await expect(runConfirmation(deps, job(before.applicationId), run())).resolves.toEqual({
      status: 'exists',
    });
    expect(await rows()).toEqual(old);
    expect(notifier.inputs).toHaveLength(2);
  });

  it('TC-R1-17-52 the recipient is the contact of the account at the run time', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed({ paymentState: 'not_required' });
    const snapshot = () =>
      w.sql<{ snapshot: unknown }>(DATABASE, (client) =>
        client.query('select profile_snapshot as snapshot from application where id = $1::bigint', [
          applicationId,
        ]),
      );
    const before = await snapshot();
    await w.sql('prb_central', (client) =>
      client.query('update public.candidate_account set mobile = $2 where id = $1', [
        candidateId,
        '9876610099',
      ]),
    );
    const { deps, notifier } = setup(w);
    await runConfirmation(deps, job(applicationId), run());
    expect(notifier.inputs[0]).toMatchObject({ channel: 'sms', recipient: '9876610099' });
    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-17-53 the rows write the audit event and the trigger rows', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const a11 = await w.seed({ candidate: A11, paymentState: 'not_required' });
    const centralBefore = (await auditCounts(w.audit)).prb_central;
    const { deps } = setup(w);
    await runConfirmation(deps, job(applicationId), run('confirmation-drive_a-a1'));
    await runConfirmation(deps, job(a11.applicationId), run('confirmation-drive_a-a11'));
    const events = await w.events('application.confirmation');
    expect(events).toHaveLength(2);
    const [first, second] = events;
    expect(first).toMatchObject({
      action: 'application.confirmation_queued',
      object_type: 'application_message',
      object_id: applicationId,
      actor_id: 'documents',
      actor_role: 'system',
      ip: null,
      request_id: 'confirmation-drive_a-a1',
    });
    expect(first?.new_value).toEqual({
      language: 'en',
      channels: [
        { channel: 'sms', state: 'queued', templateCode: 'application_complete_sms_en' },
        { channel: 'email', state: 'queued', templateCode: 'application_complete_email_en' },
      ],
    });
    expect(second?.object_id).toBe(a11.applicationId);
    expect(second?.new_value).toEqual({
      language: 'en',
      channels: [
        { channel: 'sms', state: 'queued', templateCode: 'application_complete_sms_en' },
        { channel: 'email', state: 'skipped', templateCode: 'application_complete_email_en' },
      ],
    });
    const changes = await w.changes('application_message');
    expect(changes).toHaveLength(4);
    for (const change of changes) expect(change.operation).toBe('INSERT');
    expect(changes.slice(0, 2).map((change) => change.txid)).toEqual([first?.txid, first?.txid]);
    expect(changes.slice(2).map((change) => change.txid)).toEqual([second?.txid, second?.txid]);
    expect((await auditCounts(w.audit)).prb_central).toEqual(centralBefore);
    const text = JSON.stringify(events);
    for (const value of ['9876610011', 'WC24000003', 'example.test', '@']) {
      expect(text).not.toContain(value);
    }
  });

  it('TC-R1-17-53 the insert of the 2 rows deletes the todo row in the same transaction', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const rows = () =>
      w.sql<{ kind: string }>(DATABASE, (client) =>
        client.query(
          'select kind from document_todo where application_id = $1::bigint order by kind',
          [applicationId],
        ),
      );
    expect(await rows()).toEqual([{ kind: 'application_pdf' }, { kind: 'confirmation' }]);
    const { deps } = setup(w);
    await runConfirmation(deps, job(applicationId), run('confirmation-drive_a-todo'));
    expect(await rows()).toEqual([{ kind: 'application_pdf' }]);
    const [event] = await w.events('application.confirmation_queued');
    expect(await w.changes('document_todo')).toEqual([
      { table_name: 'document_todo', operation: 'DELETE', txid: event?.txid },
    ]);
  });

  it('TC-R1-17-58 a confirmation job of another drive or with a recipient sends nothing', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const { deps, notifier } = setup(w);
    const extra = await jobErrorOf(
      runConfirmation(
        deps,
        { ...job(applicationId), recipient: '9000000000' } as unknown as ReturnType<typeof job>,
        run(),
      ),
    );
    expect(extra.code).toBe('bad_job_data');
    await expect(runConfirmation(deps, job(applicationId, 'drive_b'), run())).resolves.toEqual({
      status: 'not_found',
    });
    expect(notifier.inputs).toEqual([]);
    expect(await w.messages(applicationId)).toEqual([]);
  });

  it('TC-R1-17-55 the log lines of the confirmation job have only the permitted fields', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const pending = await w.seed({
      candidate: { ...A10, mobile: '9876610020', email: 'r20@example.test' },
    });
    const { deps, notifier } = setup(w);
    // A NotifyError: the job error is internal_error, the line has the code of the NotifyError.
    notifier.failNext = new NotifyError('invalid_recipient');
    const notifyError = await jobErrorOf(runConfirmation(deps, job(applicationId), run()));
    expect(notifyError.code).toBe('internal_error');
    expect(lines(w, 'confirmation_retry')[0]?.fields).toMatchObject({
      errorCode: 'invalid_recipient',
    });
    await runConfirmation(deps, job(applicationId), run());
    await runConfirmation(deps, job(applicationId), run());
    await runConfirmation(deps, job(pending.applicationId), run());
    await runConfirmation(deps, job('123456'), run());
    await jobErrorOf(runConfirmation(deps, { driveCode: 'drive_a', applicationId: 'x' }, run()));
    // The last attempt and a permanent error give the line confirmation_failed.
    notifier.failNext = new Error('9876610001 ananya@example.test');
    const other = await w.seed({
      paymentState: 'not_required',
      candidate: { ...A11, mobile: '9876610021', applicationNo: 'WC24000021' },
    });
    const last = await jobErrorOf(
      runConfirmation(deps, job(other.applicationId), run('confirmation-x', true)),
    );
    expect(last.message).toBe('internal_error');
    const events = new Set<string>();
    for (const entry of w.logs) {
      const event = String(entry.fields.event);
      expect(event).toMatch(/^confirmation_/);
      events.add(event);
      for (const key of Object.keys(entry.fields)) {
        expect(ALLOWED_LOG_FIELDS.has(key), `${event} ${key}`).toBe(true);
      }
      expect(entry.fields.jobId).toEqual(expect.any(String));
    }
    expect([...events].sort()).toEqual([
      'confirmation_exists',
      'confirmation_failed',
      'confirmation_queued',
      'confirmation_retry',
      'confirmation_skipped',
    ]);
    const queued = lines(w, 'confirmation_queued')[0]?.fields;
    expect(queued).toMatchObject({ driveCode: DRIVE, applicationId });
    expect(typeof queued?.jobId).toBe('string');
    expect(queued).not.toHaveProperty('templateCode');
  });

  it('TC-R1-17-55 a null notifier gives notify_disabled and no row', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const { deps } = setup(w, { notifier: null });
    const error = await jobErrorOf(runConfirmation(deps, job(applicationId), run()));
    expect(error.code).toBe('notify_disabled');
    expect(await w.messages(applicationId)).toEqual([]);
    expect(lines(w, 'confirmation_retry')[0]?.fields).toMatchObject({
      errorCode: 'notify_disabled',
    });
  });

  it('TC-R1-17-55 an account that does not exist gives account_not_found', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed({ paymentState: 'not_required' });
    await w.sql('prb_central', (client) =>
      client.query('delete from public.candidate_account where id = $1', [candidateId]),
    );
    const { deps, notifier } = setup(w);
    const error = await jobErrorOf(runConfirmation(deps, job(applicationId), run()));
    expect(error.code).toBe('account_not_found');
    expect(notifier.inputs).toEqual([]);
    expect(lines(w, 'confirmation_failed')).toHaveLength(1);
    expect(UUID.test(candidateId)).toBe(true);
  });
});
