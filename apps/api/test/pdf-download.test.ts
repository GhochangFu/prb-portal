// The download of the application PDF (R1-17 lead decision L7): the route gives a redirect to a
// signed GET link of the newest document of the application of the account of the session. The
// route takes no application ID; it writes no row, 1 audit event with no data change (owner
// decision of 2026-12-16, Q7 (b)), and 1 log line with no link, no key and no candidate value.
import { createHash, randomUUID } from 'node:crypto';
import { Reflector } from '@nestjs/core';
import { hashPassword } from '@prb/accounts';
import { ConfigError } from '@prb/config';
import { runApplicationPdf } from '@prb/documents/jobs';
import {
  E1,
  F1,
  K1,
  createFakeRenderer,
  efrSeedOptions,
  legacySeedOptions,
  seedSubmittedApplication,
  type LegacyCandidate,
  type SeedOptions,
} from '@prb/documents/test-support';
import { createFileStore } from '@prb/files';
import { driveDb, withAdmin } from '@prb/test-world';
import { testPassword } from '@prb/testing';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationPdfController } from '../src/application/application-pdf.controller.js';
import { IS_PUBLIC } from '../src/common/public.decorator.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import { ARGON2, eventsOf, expectError, type ApiApp } from './account-world.js';
import {
  expectNoFileSecret,
  filesConfig,
  logTexts,
  withoutRouteName,
  objectStore,
  stopStore,
} from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  P1,
  T1,
  countsOf,
  draftD4,
  keyOfLink,
  pdf,
  pdfBytes,
  pdfHolder,
  seedDocument,
  setClock,
  submittedCand,
  useSubmitWorld,
  usePdfStore,
} from './pdf-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const STAFF_COOKIE = '__Host-prb_staff';

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

// A redirect of DL: 302, no body, no-store, a Location on the origin of the store. The link.
function redirectOf(res: request.Response): string {
  expect(res.status, res.text).toBe(302);
  expect(res.text).toBe('');
  expect(res.headers['cache-control']).toBe('no-store');
  const location = res.headers.location;
  if (location === undefined) throw new Error('no Location');
  expect(new URL(location).origin).toBe(new URL(objectStore().endpoint).origin);
  return location;
}

function base64Sha(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('base64');
}

// The audit events of the downloads of 1 application (object application, ID of the application).
async function pdfEvents(
  w: ProfileWorld,
  applicationId: string,
): Promise<Record<string, unknown>[]> {
  return withAdmin(w.pg, driveDb(DBW), async (client) => {
    const result = await client.query<Record<string, unknown>>(
      "select * from public.audit_event where action = 'application.pdf_downloaded' and object_id = $1 order by id",
      [applicationId],
    );
    return result.rows;
  });
}

/**
 * P20 of R1-76: the legacy candidate F1 on version 2 of the drive file with the legacy template
 * (seedSubmittedApplication of @prb/documents), and its PDF made by the job with the key K1 and the
 * fake renderer. A known password replaces the unusable hash of the seed, for the login.
 */
async function legacyCandidate(
  w: ProfileWorld,
  c: ApiApp,
): Promise<{ id: string; applicationId: string; cookie: string }> {
  return seededCandidate(w, c, F1, legacySeedOptions(F1));
}

/**
 * P30 of R1-88: the EFR-like candidate E1 on the drive file with a pdf block (efrSeedOptions), and
 * its PDF made by the job with the key K1 and the fake renderer.
 */
async function efrCandidate(
  w: ProfileWorld,
  c: ApiApp,
): Promise<{ id: string; applicationId: string; cookie: string }> {
  return seededCandidate(w, c, E1, efrSeedOptions(E1));
}

async function seededCandidate(
  w: ProfileWorld,
  c: ApiApp,
  candidate: LegacyCandidate,
  options: SeedOptions,
): Promise<{ id: string; applicationId: string; cookie: string }> {
  const config = filesConfig();
  const root = createFileStore({ ...config, s3: { ...config.s3, ...objectStore().rootKeys } });
  const store = createFileStore(config);
  try {
    const seeded = await seedSubmittedApplication(
      { audit: w.pg, store: root },
      { ...options, driveCode: DBW },
    );
    const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
    const result = await runApplicationPdf(
      {
        centralDatabaseUrl: w.pg.appUrl,
        store,
        renderer: createFakeRenderer(),
        logger: silent,
        checksumKey: K1,
      },
      { driveCode: DBW, applicationId: seeded.applicationId },
      { jobId: 'pdf-wbp_cons_2024-39', lastAttempt: true },
    );
    expect(result).toEqual({ status: 'made' });
    const password = testPassword('candidate');
    const passwordHash = await hashPassword(password, ARGON2);
    await w.pg.guardOff('prb_central', (client) =>
      client.query('update public.candidate_account set password_hash = $2 where id = $1', [
        seeded.candidateId,
        passwordHash,
      ]),
    );
    const cookie = await w.login(c, candidate.profile.contact.mobile, password);
    return { id: seeded.candidateId, applicationId: seeded.applicationId, cookie };
  } finally {
    root.close();
    store.close();
  }
}

describe('the download of the application PDF', () => {
  it('TC-R1-17-31 the owner gets a redirect to a signed link of the PDF', async () => {
    const { w, c } = await setup();
    const p1 = await submittedCand(w, c);
    expect(p1.applicationNo).toBe('WC240000001');
    const first = await seedDocument(w, DBW, p1.applicationId, pdfBytes('first'));
    const link = redirectOf(await pdf(c, p1.cookie, DBW));
    expect(keyOfLink(link)).toBe(first.key);
    const got = await fetch(link);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('application/pdf');
    expect(got.headers.get('content-disposition')).toBe('attachment; filename="WC240000001.pdf"');
    const bytes = new Uint8Array(await got.arrayBuffer());
    expect(base64Sha(bytes)).toBe(first.sha256);

    // With 2 rows the link is for the row with the highest id.
    const second = await seedDocument(w, DBW, p1.applicationId, pdfBytes('second'));
    const newer = redirectOf(await pdf(c, p1.cookie, DBW));
    expect(keyOfLink(newer)).toBe(second.key);
    const again = await fetch(newer);
    expect(again.status).toBe(200);
    expect(base64Sha(new Uint8Array(await again.arrayBuffer()))).toBe(second.sha256);
  });

  it('TC-R1-17-32 a caller with no permission gets no PDF', async () => {
    const { w, c } = await setup();
    const p1 = await submittedCand(w, c);
    const doc1 = await seedDocument(w, DBW, p1.applicationId, pdfBytes('p1'));
    const p3 = await submittedCand(w, c, 'RAHUL DAS');
    expect(p3.applicationNo).toBe('WC240000002');
    const forbidden = [p1.applicationNo, doc1.key, 'ANANYA'];

    const answers: request.Response[] = [];
    // (a) No cookie.
    const none = await pdf(c, undefined, DBW);
    expectError(none, 401, 'unauthorized');
    answers.push(none);
    // (b) A cookie that is not a session.
    const fake = await pdf(c, '__Host-prb_session=not-a-session', DBW);
    expectError(fake, 401, 'unauthorized');
    answers.push(fake);
    // (b) A real session that has ended: before its end the owner gets the link; after the TTL of
    // Redis ended the session, 401.
    redirectOf(await pdf(c, p1.cookie, DBW));
    const sessionKey = w.sessionKey(p1.cookie.slice(p1.cookie.indexOf('=') + 1));
    expect(await w.redis.pexpire(sessionKey, 1)).toBe(1);
    await expect.poll(() => w.redis.exists(sessionKey)).toBe(0);
    const ended = await pdf(c, p1.cookie, DBW);
    expectError(ended, 401, 'unauthorized');
    answers.push(ended);
    // (c) P3 with the ID and the number of the application of P1 in the query.
    const query = `?applicationId=${p1.applicationId}&applicationNo=${p1.applicationNo}`;
    const notReady = await pdf(c, p3.cookie, DBW, { query });
    expectError(notReady, 404, 'pdf_not_ready');
    answers.push(notReady);
    const doc3 = await seedDocument(w, DBW, p3.applicationId, pdfBytes('p3'));
    const own = await pdf(c, p3.cookie, DBW, { query });
    const link = redirectOf(own);
    expect(keyOfLink(link)).toBe(doc3.key);
    const got = await fetch(link);
    expect(got.status).toBe(200);
    expect(base64Sha(new Uint8Array(await got.arrayBuffer()))).toBe(doc3.sha256);
    answers.push(own);
    // (d) P3 on a drive that is not known.
    const unknown = await pdf(c, p3.cookie, 'xx_2099');
    expectError(unknown, 404, 'drive_not_found');
    answers.push(unknown);
    // (e) A session of the staff session store of the admin group.
    const m = await w.m();
    const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false });
    const staffId = randomUUID();
    const staff = await sessions.create(staffId, await sessions.generation(staffId));
    if (staff === undefined) throw new Error('no staff session');
    const staffRes = await pdf(c, `${STAFF_COOKIE}=${staff.token}`, DBW);
    expectError(staffRes, 401, 'unauthorized');
    answers.push(staffRes);

    for (const res of answers) {
      const text = `${res.text} ${res.headers.location ?? ''}`;
      for (const value of forbidden) expect(text.includes(value), value).toBe(false);
    }
    expect(String(own.headers.location)).not.toContain(doc1.key);
  });

  it('TC-R1-17-33 an application with no PDF gives 404 with a code only', async () => {
    const { w, c } = await setup();
    const drafted = await draftD4(w, c, P1);
    const draftOnly = await pdf(c, drafted.cookie, DBW);
    expectError(draftOnly, 404, 'application_not_found');
    const submitted = await submittedCand(w, c);
    const notMade = await pdf(c, submitted.cookie, DBW);
    expectError(notMade, 404, 'pdf_not_ready');
    for (const res of [draftOnly, notMade]) {
      for (const text of ['stack', 'documents/', 'application_document', 'select', 'at ']) {
        expect(res.text.includes(text), text).toBe(false);
      }
    }
  });

  it('TC-R1-17-34 the link has the life of the read links and each download writes 1 audit event', async () => {
    const { w, c } = await setup();
    const p1 = await submittedCand(w, c);
    const doc = await seedDocument(w, DBW, p1.applicationId, pdfBytes('ttl'));
    usePdfStore(c, { readLinkTtlSeconds: 2 });
    const before = await countsOf(w, DBW, p1.id);
    const links: string[] = [];
    for (let i = 0; i < 3; i += 1) links.push(redirectOf(await pdf(c, p1.cookie, DBW)));
    const [first] = links;
    if (first === undefined) throw new Error('no link');
    expect(keyOfLink(first)).toBe(doc.key);
    expect((await fetch(first)).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect((await fetch(first)).status).toBe(403);
    const after = await countsOf(w, DBW, p1.id);
    // Owner decision of 2026-12-16 (Q7, DC4 (b)): 1 audit event for each download, no data change.
    expect(after.events).toBe((before.events ?? 0) + 3);
    expect(after.changes).toBe(before.changes);
    expect(await pdfEvents(w, p1.applicationId)).toHaveLength(3);
    expect(eventsOf(c, 'application_pdf_link_issued')).toHaveLength(3);
  });

  it('TC-R1-17-65 a download writes 1 audit event with no key, no link and no value; a refusal writes none', async () => {
    const { w, c } = await setup();
    const drafted = await draftD4(w, c, P1);
    const p3 = await submittedCand(w, c, 'RAHUL DAS');
    const p1 = await submittedCand(w, c);
    const doc = await seedDocument(w, DBW, p1.applicationId, pdfBytes('audit'));
    const before = await countsOf(w, DBW, p1.id);
    // Refusals: no session (401), no PDF yet (404 pdf_not_ready), no application (404).
    expect((await pdf(c, undefined, DBW)).status).toBe(401);
    expectError(await pdf(c, p3.cookie, DBW), 404, 'pdf_not_ready');
    expectError(await pdf(c, drafted.cookie, DBW), 404, 'application_not_found');
    expect((await countsOf(w, DBW, p1.id)).events).toBe(before.events);
    expect(await pdfEvents(w, p3.applicationId)).toHaveLength(0);

    const link = redirectOf(await pdf(c, p1.cookie, DBW));
    const after = await countsOf(w, DBW, p1.id);
    expect(after.events).toBe((before.events ?? 0) + 1);
    expect(after.changes).toBe(before.changes);
    const events = await pdfEvents(w, p1.applicationId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'application.pdf_downloaded',
      actor_role: 'candidate',
      actor_id: p1.id,
      object_type: 'application',
      object_id: p1.applicationId,
      old_value: null,
      new_value: null,
    });
    const text = JSON.stringify(events[0]);
    for (const value of [
      link,
      new URL(link).search,
      'X-Amz-',
      'documents/',
      doc.key,
      p1.applicationNo,
      'ANANYA',
    ]) {
      expect(text.includes(value), value).toBe(false);
    }
  });

  it('TC-R1-17-35 no log line has the link, the key or a candidate value', async () => {
    const w = world();
    w.configure({ LOG_LEVEL: 'debug' });
    setClock(w, T1);
    const c = await w.c();
    const p1 = await submittedCand(w, c);
    const doc = await seedDocument(w, DBW, p1.applicationId, pdfBytes('logs'));
    const link = redirectOf(await pdf(c, p1.cookie, DBW));
    expect((await pdf(c, undefined, DBW)).status).toBe(401);
    const p3 = await submittedCand(w, c, 'RAHUL DAS');
    expect((await pdf(c, p3.cookie, DBW)).status).toBe(404);
    expect((await pdf(c, p3.cookie, 'xx_2099')).status).toBe(404);

    const issued = eventsOf(c, 'application_pdf_link_issued');
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({
      accountId: p1.id,
      driveCode: DBW,
      applicationId: p1.applicationId,
      documentId: doc.id,
    });
    expect(issued[0]?.requestId).toEqual(expect.any(String));

    const { lines, spans } = logTexts();
    const url = new URL(link);
    const forbidden = [
      link,
      url.search,
      'X-Amz-',
      'documents/',
      doc.key,
      p1.applicationNo,
      p3.applicationNo,
      'ANANYA',
      'RAHUL',
      'Kolkata',
    ];
    for (const [where, texts] of [
      ['log line', lines],
      ['span', spans],
    ] as const) {
      texts.map(withoutRouteName).forEach((text, index) => {
        for (const value of forbidden) {
          expect(text.includes(value), `${where} ${String(index)} has ${value}`).toBe(false);
        }
      });
    }
    expectNoFileSecret(lines, spans);
  });

  it('TC-R1-17-57 a drive code with SQL characters gives 404', async () => {
    const { w, c } = await setup();
    const p1 = await submittedCand(w, c);
    await seedDocument(w, DBW, p1.applicationId, pdfBytes('sql'));
    for (const code of [
      encodeURIComponent("wbp_cons_2024';--"),
      encodeURIComponent("' or 1=1 --"),
    ]) {
      expectError(await pdf(c, p1.cookie, code), 404, 'drive_not_found');
    }
    const counts = await withAdmin(w.pg, driveDb(DBW), async (client) => {
      const result = await client.query<{ application: number; document: number }>(
        'select (select count(*) from public.application)::int as application, (select count(*) from public.application_document)::int as document',
      );
      return result.rows[0];
    });
    expect(counts).toStrictEqual({ application: 1, document: 1 });
  });

  it('TC-R1-17-32 the other methods of the path give 404 with a session, and no route is public', async () => {
    const { w, c } = await setup();
    const p1 = await submittedCand(w, c);
    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      expect((await pdf(c, p1.cookie, DBW, { method })).status, method).toBe(404);
      expect([401, 403]).toContain((await pdf(c, undefined, DBW, { method })).status);
    }
    const reflector = new Reflector();
    const proto = ApplicationPdfController.prototype as unknown as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (name === 'constructor' || typeof handler !== 'function') continue;
      expect(reflector.get<boolean | undefined>(IS_PUBLIC, handler), name).toBeUndefined();
    }
    expect(reflector.get<boolean | undefined>(IS_PUBLIC, ApplicationPdfController)).toBeUndefined();
  });

  it('TC-R1-17-60 a store setting error gives 503 with no detail', async () => {
    const { w, c } = await setup();
    const p1 = await submittedCand(w, c);
    await seedDocument(w, DBW, p1.applicationId, pdfBytes('503'));
    const holder = pdfHolder(c);
    const spy = vi.spyOn(holder, 'get').mockImplementation(() => {
      throw new ConfigError(['FILES_S3_BUCKET']);
    });
    const res = await pdf(c, p1.cookie, DBW);
    expectError(res, 503, 'storage_unavailable');
    expect(res.headers['retry-after']).toBe('30');
    const host = new URL(objectStore().endpoint);
    for (const text of [host.host, host.hostname, objectStore().filesBucket, 'stack', 'Error']) {
      expect(res.text.includes(text), text).toBe(false);
    }
    const lines = eventsOf(c, 'application_pdf_storage_unavailable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ settings: ['FILES_S3_BUCKET'], driveCode: DBW });
    spy.mockRestore();

    // With the store server stopped, the route still gives the link: it makes no call to the store.
    usePdfStore(c);
    await stopStore();
    redirectOf(await pdf(c, p1.cookie, DBW));
  });

  it('TC-R1-76-39 the legacy PDF goes only to its owner', async () => {
    const { w, c } = await setup();
    // P21 first: its submit uses the published version 1 of the drive.
    const p21 = await submittedCand(w, c);
    const p20 = await legacyCandidate(w, c);
    const [row] = await withAdmin(w.pg, driveDb(DBW), async (client) => {
      const result = await client.query<{ sha256: string; template_code: string }>(
        'select sha256, template_code from public.application_document where application_id = $1 order by id',
        [p20.applicationId],
      );
      return result.rows;
    });
    expect(row?.template_code).toBe('application_pdf_legacy');

    const none = await pdf(c, undefined, DBW);
    expectError(none, 401, 'unauthorized');
    const other = await pdf(c, p21.cookie, DBW, { query: '?applicationNo=TV26000001' });
    expectError(other, 404, 'pdf_not_ready');
    for (const res of [none, other]) {
      for (const value of ['TV26000001', 'PRIYA']) {
        expect(`${res.text} ${res.headers.location ?? ''}`.includes(value), value).toBe(false);
      }
    }

    const link = redirectOf(await pdf(c, p20.cookie, DBW));
    const got = await fetch(link);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-disposition')).toBe('attachment; filename="TV26000001.pdf"');
    expect(base64Sha(new Uint8Array(await got.arrayBuffer()))).toBe(row?.sha256);

    const events = await pdfEvents(w, p20.applicationId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor_role: 'candidate', actor_id: p20.id });
    expect(await pdfEvents(w, p21.applicationId)).toHaveLength(0);
  });

  it('TC-R1-151-44 (download) a PDF of an older legacy version goes out as it is', async () => {
    const { w, c } = await setup();
    const p1 = await submittedCand(w, c);
    for (const version of [4, 7]) {
      const old = await seedDocument(
        w,
        DBW,
        p1.applicationId,
        pdfBytes(`version ${String(version)}`),
        { template: { code: 'application_pdf_legacy', version } },
      );
      const link = redirectOf(await pdf(c, p1.cookie, DBW));
      expect(keyOfLink(link)).toBe(old.key);
      const got = await fetch(link);
      expect(got.status).toBe(200);
      expect(base64Sha(new Uint8Array(await got.arrayBuffer()))).toBe(old.sha256);
    }
  });

  it('TC-R1-88-39 the PDF of a drive with a pdf block goes only to its owner', async () => {
    const { w, c } = await setup();
    // P31 first: its submit uses the published version 1 of the drive; it has no PDF.
    const p31 = await submittedCand(w, c);
    const p30 = await efrCandidate(w, c);
    const [row] = await withAdmin(w.pg, driveDb(DBW), async (client) => {
      const result = await client.query<{
        sha256: string;
        template_code: string;
        template_version: number;
      }>(
        'select sha256, template_code, template_version from public.application_document where application_id = $1 order by id',
        [p30.applicationId],
      );
      return result.rows;
    });
    expect(row?.template_code).toBe('application_pdf_legacy');
    // R1-151: version 9 (the lines template with the fee lines only when a fee applies).
    expect(row?.template_version).toBe(9);

    const none = await pdf(c, undefined, DBW);
    expectError(none, 401, 'unauthorized');
    const other = await pdf(c, p31.cookie, DBW, { query: '?applicationNo=EF27000001' });
    expectError(other, 404, 'pdf_not_ready');
    for (const res of [none, other]) {
      for (const value of ['EF27000001', 'BIKASH', 'WB-TEST-0099']) {
        expect(`${res.text} ${res.headers.location ?? ''}`.includes(value), value).toBe(false);
      }
    }

    const link = redirectOf(await pdf(c, p30.cookie, DBW));
    const got = await fetch(link);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-disposition')).toBe('attachment; filename="EF27000001.pdf"');
    expect(base64Sha(new Uint8Array(await got.arrayBuffer()))).toBe(row?.sha256);

    const events = await pdfEvents(w, p30.applicationId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor_role: 'candidate', actor_id: p30.id });
    expect(await pdfEvents(w, p31.applicationId)).toHaveLength(0);
  });
});
