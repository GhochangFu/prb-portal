// The readers of the contact values after a contact change request (R1-105, design section 9): the
// application of before keeps its snapshot, its document and its checksum; each reader that sends
// or shows a contact value takes the stored value of the account at that time.
import { createHash } from 'node:crypto';
import { findAccountById, type CandidateAccount } from '@prb/accounts';
import { runConfirmation, runEditNotice, type DocumentJobData } from '@prb/documents/jobs';
import {
  createNotifier,
  loadOtpConfig,
  openNotificationQueue,
  type JobPayload,
  type Notifier,
} from '@prb/notify';
import { driveDb } from '@prb/test-world';
import { Redis } from 'ioredis';
import { afterEach, describe, expect, it } from 'vitest';
import { RESET_OTP } from './account-flows.js';
import { ACCOUNT, type ApiApp, type Row } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  atSeconds,
  create,
  createBody,
  useContactAdminWorld,
} from './contact-request-admin-world.js';
import {
  A1,
  DAY,
  E1,
  N1,
  appDb,
  openFor,
  postComplete,
  sendCodes,
  type Person as PublicPerson,
} from './contact-request-world.js';
import {
  B1,
  DE,
  DE10,
  DE2,
  E_MID,
  T1,
  applicationOf,
  editDrive,
  editSections,
  editToken,
  moveTo,
  plus,
  requestCodes,
  save,
  setClock,
  submittedOn,
  type Person,
  type Submitted,
} from './edit-world.js';
import { pdf, pdfBytes, keyOfLink, seedDocument, usePdfStore } from './pdf-world.js';
import { PROFILE, type ProfileWorld } from './profile-world.js';
import { fillDraft, readDraft, submit, useSubmitWorld } from './submit-world.js';

const TIMEOUT = 120_000;
// In JSON form: the text of E1 ends with the old e-mail address.
const OLD = [`"${A1.mobile}"`, `"${A1.email}"`];
const A1_PERSON: Person = {
  name: A1.name,
  dob: A1.dateOfBirth,
  gender: 'female',
  category: 'UR',
  mobile: A1.mobile,
  email: A1.email,
};

// The recipients of the jobs, each job "channel recipient", sorted.
function recipientsOf(jobs: readonly JobPayload[]): string[] {
  return jobs.map((job) => `${job.channel} ${job.recipient}`).sort();
}

// The new jobs of the queue after fn.
async function newJobs(w: ProfileWorld, fn: () => Promise<unknown>): Promise<JobPayload[]> {
  const before = new Set((await w.jobPayloads()).map((job) => JSON.stringify(job)));
  await fn();
  return (await w.jobPayloads()).filter((job) => !before.has(JSON.stringify(job)));
}

describe('an application of before the change', () => {
  const world = useSubmitWorld();
  const closers: (() => Promise<unknown>)[] = [];

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  });

  // The notifier of the document jobs of the worker, on the queue of the world.
  function notifierOf(w: ProfileWorld): Notifier {
    const connection = new Redis(w.redisUrl, { maxRetriesPerRequest: null });
    const queue = openNotificationQueue({ connection, prefix: w.queuePrefix });
    closers.push(
      () => queue.close(),
      () => connection.quit(),
    );
    const otp = loadOtpConfig({ ...w.env, NODE_ENV: 'test' });
    return createNotifier({
      queue,
      jobKey: otp.notifyJobKey,
      attempts: otp.attempts,
      backoffMs: otp.backoffMs,
      now: () => w.now(),
    });
  }

  async function accountOf(w: ProfileWorld, id: string): Promise<CandidateAccount> {
    const account = await findAccountById(appDb(w), id);
    if (account === undefined) throw new Error('no account');
    return account;
  }

  // RB of the account at the time, completed 1 day and 1 minute later. The new contact values are
  // in `who`, and the clock stays at the time of the completion.
  async function changeBoth(
    w: ProfileWorld,
    c: ApiApp,
    who: Submitted,
    iso: string,
  ): Promise<void> {
    const account = await accountOf(w, who.id);
    setClock(w, iso);
    await openFor(w, account, 'both');
    const later = plus(iso, DAY + 60);
    setClock(w, later);
    const person: PublicPerson = {
      registrationNo: account.registrationNo,
      dateOfBirth: A1.dateOfBirth,
    };
    const done = await postComplete(c, person, await sendCodes(w, c, person));
    expect(done.status, done.text).toBe(204);
    who.mobile = N1;
    who.email = E1;
    await moveTo(w, c, who, later);
  }

  // The document rows of the application.
  function documents(w: ProfileWorld, applicationId: string): Promise<Row[]> {
    return w.pg.guardOff(driveDb(DE), async (client) => {
      const result = await client.query<Row>(
        'select * from public.application_document where application_id = $1 order by id',
        [applicationId],
      );
      return result.rows;
    });
  }

  it(
    'TC-R1-105-73 the submitted application, its PDF and its checksum keep the old values, and a later submit has the new values',
    async () => {
      const w = world();
      await editDrive(w, DE);
      await editDrive(w, DE2);
      const c = await w.c();
      usePdfStore(c);
      const who = await submittedOn(w, c, DE, A1_PERSON);
      const bytes = pdfBytes('A1');
      const seeded = await seedDocument(w, DE, who.applicationId, bytes);
      const draft = await fillDraft(c, who, DE2, editSections());
      const before = await applicationOf(w, DE, who.id);
      expect(before?.profile_snapshot).toMatchObject({
        contact: { mobile: A1.mobile, email: A1.email },
      });
      const documentRows = await documents(w, who.applicationId);
      expect(documentRows).toHaveLength(1);

      await changeBoth(w, c, who, plus(T1, 3600));

      expect(await applicationOf(w, DE, who.id)).toStrictEqual(before);
      expect(await documents(w, who.applicationId)).toStrictEqual(documentRows);
      const link = await pdf(c, who.cookie, DE);
      expect(link.status, link.text).toBe(302);
      const location = String(link.headers.location);
      expect(keyOfLink(location)).toBe(seeded.key);
      const loaded = await fetch(location);
      expect(loaded.status).toBe(200);
      const read = Buffer.from(await loaded.arrayBuffer());
      expect(read.equals(Buffer.from(bytes))).toBe(true);
      expect(createHash('sha256').update(read).digest('base64')).toBe(seeded.sha256);

      const view = await readDraft(c, who.cookie, DE2);
      expect(view.status, view.text).toBe(200);
      const checklist = (view.body as { checklist: { id: string }[] }).checklist.map(
        (item) => item.id,
      );
      const sent = await submit(c, who.cookie, DE2, {
        version: draft.version,
        checklist,
        declaration: true,
        place: 'Kolkata',
      });
      expect(sent.status, sent.text).toBe(200);
      const second = await applicationOf(w, DE2, who.id);
      expect(second?.profile_snapshot).toMatchObject({ contact: { mobile: N1, email: E1 } });
    },
    TIMEOUT,
  );

  it(
    'TC-R1-105-74 the messages of jobs of before the change, the codes of an edit and of a reset, the account and the profile have the new values',
    async () => {
      const w = world();
      await editDrive(w, DE10);
      const c = await w.c();
      const who = await submittedOn(w, c, DE10, A1_PERSON);
      await moveTo(w, c, who, E_MID);
      const edited = await save(c, who.cookie, DE10, B1(await editToken(w, c, who, DE10)));
      expect(edited.status, edited.text).toBe(200);

      // The 2 jobs wait in the queue from before the change: they have only the IDs.
      const confirmation: DocumentJobData = { driveCode: DE10, applicationId: who.applicationId };
      const notice: DocumentJobData = { ...confirmation, editNo: 1 };

      await changeBoth(w, c, who, plus(E_MID, 600));

      const deps = {
        centralDatabaseUrl: w.pg.appUrl,
        notifier: notifierOf(w),
        logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
        now: () => w.now(),
      };
      const run = { jobId: 'job-1', lastAttempt: true };
      const messages = await newJobs(w, async () => {
        expect(await runConfirmation(deps, confirmation, run)).toEqual({ status: 'queued' });
        expect(await runEditNotice(deps, notice, run)).toEqual({ status: 'queued' });
      });
      expect(messages.length).toBeGreaterThanOrEqual(2);
      expect(new Set(recipientsOf(messages))).toEqual(new Set([`email ${E1}`, `sms ${N1}`]));

      // requestCodes takes 1 new job for N1 and 1 new job for E1.
      const codes = await newJobs(w, () => requestCodes(w, c, who, DE10));
      expect(recipientsOf(codes)).toEqual([`email ${E1}`, `sms ${N1}`]);

      // After the wait of a new code for the same recipient.
      setClock(w, plus(E_MID, 600 + DAY + 60 + 120));
      const reset = await newJobs(w, async () => {
        const res = await c.send('post', RESET_OTP, { body: { login: N1 } });
        expect(res.status, res.text).toBe(202);
        await expect
          .poll(async () =>
            (await w.jobPayloads()).some((job) => job.templateCode.includes('password_reset')),
          )
          .toBe(true);
      });
      expect(new Set(reset.map((job) => job.recipient))).toEqual(new Set([N1]));

      const account = await c.send('get', ACCOUNT, { cookie: who.cookie });
      expect(account.body).toMatchObject({ mobile: N1, email: E1 });
      const profile = await c.send('get', PROFILE, { cookie: who.cookie });
      expect(profile.status).toBe(200);
      expect(profile.body).toMatchObject({ contact: { mobile: N1, email: E1 } });
      for (const old of OLD) {
        expect(account.text.includes(old)).toBe(false);
        expect(profile.text.includes(old)).toBe(false);
      }
    },
    TIMEOUT,
  );
});

describe('the helpdesk after the change', () => {
  const world = useContactAdminWorld();

  it('TC-R1-105-74 the helpdesk finds the account by the new number only and shows the new values', async () => {
    const w = world();
    const m = await w.admin();
    const a1 = await w.candidate('A1');
    const { cookie } = await w.signedIn(m, 'PA1');
    const made = await create(m, cookie, createBody(a1.id, 'both'));
    expect(made.status, made.text).toBe(201);
    atSeconds(w, DAY + 60);
    const c = await w.c();
    const person = { registrationNo: a1.registrationNo, dateOfBirth: a1.dateOfBirth };
    const done = await postComplete(c, person, await sendCodes(w, c, person));
    expect(done.status, done.text).toBe(204);

    // The super admin has the search with no grant.
    const { cookie: staff } = await w.signedIn(m, 'SA1');
    const search = async (value: string): Promise<unknown[]> => {
      const res = await m.send('post', '/admin/v1/helpdesk/search', {
        cookie: staff,
        body: { kind: 'mobile', value },
      });
      expect(res.status, res.text).toBe(200);
      for (const text of [N1, E1, ...OLD]) expect(res.text.includes(text)).toBe(false);
      return (res.body as { items: unknown[] }).items;
    };
    // The list masks the values: the first 2 and the last 3 digits, the first 2 letters.
    expect(await search(N1)).toMatchObject([
      { candidateId: a1.id, mobile: '98XXXXX111', email: 'ne***@example.test' },
    ]);
    expect(await search(A1.mobile)).toEqual([]);

    const detail = await m.send('get', `/admin/v1/helpdesk/candidates/${a1.id}`, { cookie: staff });
    expect(detail.status, detail.text).toBe(200);
    // The detail shows the full values (owner Q2 of R1-25), and no old value.
    expect(detail.body).toMatchObject({ profile: { contact: { mobile: N1, email: E1 } } });
    for (const text of OLD) expect(detail.text.includes(text)).toBe(false);
    expect(await w.login(c, N1, CANDIDATE_PASSWORD)).toContain('=');
  });
});
