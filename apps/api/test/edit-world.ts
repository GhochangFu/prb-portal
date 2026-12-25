// The world of the edit tests of R1-22 (edit window after the submit): the submit world of R1-16
// (1 S3 store for each test file) with the synthetic drives of the test-case file. Each drive is a
// copy of wbp_cons_2024 v2 (the fields govt_employed and govt_organisation), recorded as version 1
// of the test drive with testDrive of draft-world.ts (the edit function puts the content of v2 in
// place of v1; planner decision P24). No file of drives/ changes. The accounts E1 to E6 have the
// invented values of the test-case file. Each test submits at T1 (in the application window of
// the drive), then moves the clock into the edit window and logs in again.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import { F1 } from '@prb/files/test-support';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { expect } from 'vitest';
import { P1 as PASSWORD, type ApiApp, type Row } from './account-world.js';
import { personal } from './drive-list-world.js';
import { ADDR1, EDU1, LANG1, type ProfileWorld } from './profile-world.js';
import {
  APP,
  EDU_W,
  SIGNATURE,
  SVC_H,
  T1,
  applicationOf,
  call,
  fillDraft,
  readDraft,
  setClock,
  start,
  submit,
  type Cand,
} from './submit-world.js';
import { testDrive } from './files-world.js';

export { T1, applicationOf, call, setClock };

type JsonObject = Record<string, unknown>;

// The drives of the test-case file.
export const DE = 't_edit_2024';
export const DE2 = 't_edit2_2024';
export const DE10 = 't_edit10_2024';
export const DN = 't_noedit_2024';
export const DF = 't_nofields_2024';
export const DFEE = 't_fee_2024';
/** TC-R1-22-91 (owner review Q12): D_E with the document caste_cert for the categories C, T, O. */
export const DDOC = 't_edoc_2024';
/** R1-85: DDOC with 2 edits and a second document, org_cert, for 1 name of the organisation. */
export const DDOC2 = 't_edoc2_2024';

// The clock values of the test-case file (UTC).
export const E_BEFORE = '2024-04-07T18:29:59.999Z';
export const E_OPEN = '2024-04-07T18:30:00.000Z';
export const E_MID = '2024-04-10T06:30:00.000Z';
export const E_LAST = '2024-04-14T18:29:59.999Z';
export const E_AFTER = '2024-04-14T18:30:00.000Z';

/** The ISO time `seconds` after `iso`. */
export function plus(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString();
}

// The editable fields of D_E and the category pairs CC.
export const EDIT_FIELDS = ['category', 'service_years', 'class_x_year', 'govt_organisation'];
export const CC = [
  { from: 'G', to: ['O', 'C', 'T'] },
  { from: 'O', to: ['G', 'C', 'T'] },
];

function editWindow(maxEdits: number): JsonObject {
  return {
    opensAt: '2024-04-08T00:00:00+05:30',
    closesAt: '2024-04-14T23:59:59+05:30',
    maxEdits,
    fields: [...EDIT_FIELDS],
    categoryChanges: JSON.parse(JSON.stringify(CC)) as unknown,
  };
}

// The parsed file of wbp_cons_2024 v2.
function v2(): JsonObject {
  return JSON.parse(
    readFileSync(join(DEFAULT_DRIVES_ROOT, 'wbp_cons_2024', 'v2.json'), 'utf8'),
  ) as JsonObject;
}

interface FeeRow {
  id: string;
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}

function feeRows(config: JsonObject): FeeRow[] {
  return ((config.rules as JsonObject).fee as { rows: FeeRow[] }).rows;
}

// A fee row with an online total of 0 (as zero-fee-world.ts).
function zero(row: FeeRow): void {
  row.applicationFee = 0;
  row.processingCharge = 0;
  row.channels.online = 0;
}

/** The edit of testDrive: the content of v2 in place of v1 (the code and the versions stay), the
 *  fee rows changed by `fees`, and the edit window changed by `window`. */
function fromV2(
  fees: 'zero' | 'keep_full',
  window: (config: JsonObject) => void,
): (config: JsonObject) => void {
  return (config) => {
    const rules = config.rules as JsonObject;
    const keep = { driveCode: config.driveCode, version: config.version, rules: rules.version };
    for (const key of Object.keys(config)) Reflect.deleteProperty(config, key);
    Object.assign(config, v2(), { driveCode: keep.driveCode, version: keep.version });
    (config.rules as JsonObject).version = keep.rules;
    feeRows(config)
      .filter((row) => fees === 'zero' || row.id !== 'fee_full')
      .forEach(zero);
    window(config);
  };
}

/** The value of govt_organisation that needs org_cert (DDOC2). */
export const ORG_OF_CERT = 'Fire Services';

function casteCert(): JsonObject {
  return {
    id: 'caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
  };
}

export const EDIT_DRIVES = {
  [DE]: fromV2('zero', (config) => {
    config.editWindow = editWindow(1);
  }),
  [DE2]: fromV2('zero', (config) => {
    config.editWindow = editWindow(2);
  }),
  [DE10]: fromV2('zero', (config) => {
    config.editWindow = editWindow(10);
  }),
  [DN]: fromV2('zero', (config) => {
    Reflect.deleteProperty(config, 'editWindow');
  }),
  // As the 2024 drive files: an edit window with no key fields.
  [DF]: fromV2('zero', () => undefined),
  // TC-R1-22-41: the fee rows of v2 (fee_full kept, the others 0) and also the pair C to G, so a
  // change to a higher fee reaches the fee check.
  [DFEE]: fromV2('keep_full', (config) => {
    const window = editWindow(1);
    window.categoryChanges = [...CC, { from: 'C', to: ['G'] }];
    config.editWindow = window;
  }),
  [DDOC]: fromV2('zero', (config) => {
    config.editWindow = editWindow(1);
    (config.rules as JsonObject).documents = [casteCert()];
  }),
  [DDOC2]: fromV2('zero', (config) => {
    config.editWindow = editWindow(2);
    (config.rules as JsonObject).documents = [
      casteCert(),
      {
        id: 'org_cert',
        label: { en: 'Certificate of the organisation', bn: 'সংস্থার শংসাপত্র' },
        requiredIf: { op: 'eq', field: 'govt_organisation', value: ORG_OF_CERT },
      },
    ];
  }),
} as const;

export type EditDrive = keyof typeof EDIT_DRIVES;

/** Records the fixture as version 1 of the test drive (state ready, published). */
export function editDrive(w: ProfileWorld, code: EditDrive): Promise<void> {
  return testDrive(w, code, EDIT_DRIVES[code]);
}

/** The content of a later version of DE (for seedVersion with code DE): the v2 content of D_E,
 *  then `change`. */
export function laterVersion(change: (config: JsonObject) => void): (config: JsonObject) => void {
  return (config) => {
    EDIT_DRIVES[DE](config);
    change(config);
  };
}

// The accounts of the test-case file.
export interface Person {
  name: string;
  dob: string;
  gender: 'male' | 'female';
  category: 'UR' | 'OBC' | 'SC' | 'ST';
  mobile: string;
  email: string;
}

export const E1: Person = {
  name: 'RITWIK SAHA',
  dob: '1996-02-20',
  gender: 'male',
  category: 'UR',
  mobile: '9876620001',
  email: 'e1@example.test',
};
export const E2: Person = {
  name: 'MOUMITA PAL',
  dob: '1992-06-15',
  gender: 'female',
  category: 'OBC',
  mobile: '9876620002',
  email: 'e2@example.test',
};
export const E3: Person = {
  name: 'SOUMEN GHOSH',
  dob: '1994-05-05',
  gender: 'male',
  category: 'UR',
  mobile: '9876620003',
  email: 'e3@example.test',
};
export const E4: Person = {
  name: 'TAPAS MURMU',
  dob: '1995-07-07',
  gender: 'male',
  category: 'SC',
  mobile: '9876620004',
  email: 'e4@example.test',
};
/** E5 (TC-R1-22-17, TC-R1-22-39): a Home Guard of category G who is 33 years old on 2024-01-01.
 *  The band g_mf (18 to 30) does not match; only the band ex_hv (18 to 40, 3 years of service)
 *  keeps the candidate eligible. */
export const E5: Person = {
  name: 'BIKASH DAS',
  dob: '1990-02-20',
  gender: 'male',
  category: 'UR',
  mobile: '9876620005',
  email: 'e5@example.test',
};
/** The fee of the row fee_full of wbp_cons_2024 v2 (rupees text, as the fee column). */
export function fullFee(): string {
  const row = feeRows(v2()).find((item) => item.id === 'fee_full');
  if (row === undefined) throw new Error('no fee_full');
  return ((row.applicationFee + row.processingCharge) / 100).toFixed(2);
}

export const E6: Person = {
  name: 'PRIYA SEN',
  dob: '1997-03-03',
  gender: 'female',
  category: 'UR',
  mobile: '9876620006',
  email: 'e6@example.test',
};

/** The same person with a new mobile number and e-mail address (n 1 to 99): "a new A1". */
export function again(person: Person, n: number): Person {
  return {
    ...person,
    mobile: `987662${String(n).padStart(2, '0')}${person.mobile.slice(-2)}`,
    email: `${String(n)}.${person.email}`,
  };
}

export interface Account extends Cand {
  person: Person;
}

/** A new account of the person with a complete profile (the R1-12 routes), logged in. */
export async function account(w: ProfileWorld, c: ApiApp, person: Person): Promise<Account> {
  const made = await w.seedAccount({
    name: person.name,
    dateOfBirth: person.dob,
    mobile: person.mobile,
    email: person.email,
    password: PASSWORD,
  });
  const cookie = await w.login(c, person.mobile, PASSWORD);
  const steps: [Parameters<ProfileWorld['put']>[0], JsonObject][] = [
    ['personal', personal(person.gender, person.category)],
    [
      'address',
      {
        permanent: ADDR1,
        confirmPermanentStateCode: ADDR1.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      },
    ],
    ['education', { items: EDU1 }],
    ['languages', { items: LANG1 }],
  ];
  for (const [version, [section, body]] of steps.entries()) {
    const res = await w.put(section, cookie, { version, ...body });
    expect(res.status, section).toBe(200);
  }
  return {
    id: made.id,
    cookie,
    mobile: person.mobile,
    email: person.email,
    password: PASSWORD,
    person,
  };
}

/** The sections of A1 on a copy of v2: govt_employed Yes with Kolkata Police, Home Guard with 3
 *  years, EDU_W. `values` changes the value of a field in its section. */
export function editSections(
  options: { service?: 'H' | 'N'; values?: JsonObject } = {},
): [string, JsonObject][] {
  const service: JsonObject =
    options.service === 'N' ? { service_group: 'N', nco: false, msp: false } : SVC_H(3, 0, 0);
  const sections: Record<string, JsonObject> = {
    personal: { govt_employed: true, govt_organisation: 'Kolkata Police', criminal_case: false },
    service,
    education: { ...EDU_W },
  };
  const sectionOf: Record<string, string> = {
    govt_employed: 'personal',
    govt_organisation: 'personal',
    criminal_case: 'personal',
    service_group: 'service',
    service_years: 'service',
    class_x_year: 'education',
  };
  for (const [id, value] of Object.entries(options.values ?? {})) {
    const section = sectionOf[id];
    if (section === undefined) throw new Error(`no section of ${id}`);
    const values: JsonObject = { ...sections[section], [id]: value };
    if (value === null) Reflect.deleteProperty(values, id);
    sections[section] = values;
  }
  return Object.entries(sections);
}

export interface Submitted extends Account {
  applicationNo: string;
  applicationId: string;
}

export interface DraftOptions {
  service?: 'H' | 'N';
  values?: JsonObject;
  /** The files of the documents, after the photo and the signature. */
  files?: readonly (readonly [string, Uint8Array])[];
}

/** A draft of the person on the drive (all sections, the files and the 2 upload declarations) at
 *  T1. The account and the draft version. */
export async function draftOf(
  w: ProfileWorld,
  c: ApiApp,
  code: string,
  person: Person,
  options: DraftOptions = {},
): Promise<Account & { version: number }> {
  setClock(w, T1);
  const made = await account(w, c, person);
  const filled = await fillDraft(c, made, code, editSections(options), [
    ['photo', F1],
    ['signature', SIGNATURE],
    ...(options.files ?? []),
  ]);
  return { ...made, version: filled.version };
}

/** A submitted application of the person on the drive at T1 (the checklist of the view, the
 *  declaration, the place Kolkata). The clock stays at T1. */
export async function submittedOn(
  w: ProfileWorld,
  c: ApiApp,
  code: string,
  person: Person,
  options: DraftOptions = {},
): Promise<Submitted> {
  return submitDraft(w, c, code, await draftOf(w, c, code, person, options));
}

/** The final submit of a full draft (see submittedOn). */
export async function submitDraft(
  w: ProfileWorld,
  c: ApiApp,
  code: string,
  made: Account & { version: number },
): Promise<Submitted> {
  const view = await readDraft(c, made.cookie, code);
  expect(view.status, view.text).toBe(200);
  const checklist = (view.body as { checklist: { id: string }[] }).checklist.map((item) => item.id);
  const res = await submit(c, made.cookie, code, {
    version: made.version,
    checklist,
    declaration: true,
    place: 'Kolkata',
  });
  expect(res.status, res.text).toBe(200);
  const row = await applicationOf(w, code, made.id);
  if (row === undefined) throw new Error('no application');
  return {
    ...made,
    applicationNo: String(row.application_no),
    applicationId: String(row.id),
  };
}

/** Sets the clock and logs the account in again. The new cookie is in the account. */
export async function moveTo(
  w: ProfileWorld,
  c: ApiApp,
  who: { mobile: string; cookie: string },
  iso: string,
): Promise<void> {
  setClock(w, iso);
  who.cookie = await w.login(c, who.mobile, PASSWORD);
}

// The routes of the edit (EV, EO, EOV, E).
export function EDIT(code: string): string {
  return `${APP(code)}/edit`;
}
export function EDIT_OTP(code: string): string {
  return `${EDIT(code)}/otp`;
}
export function EDIT_VERIFY(code: string): string {
  return `${EDIT_OTP(code)}/verify`;
}

export function ev(c: ApiApp, cookie: string | undefined, code: string): Promise<request.Response> {
  return call(c, 'get', EDIT(code), cookie === undefined ? {} : { cookie });
}

export function eo(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  body: unknown = {},
  options: { origin?: string | null } = {},
): Promise<request.Response> {
  return call(c, 'post', EDIT_OTP(code), {
    ...(cookie === undefined ? {} : { cookie }),
    body,
    ...options,
  });
}

/** The 2 OTP channels of the edit (owner answer Q5 (b)): the SMS to the mobile number and the
 *  e-mail to the e-mail address of the account. */
export type EditChannel = 'sms' | 'email';

/** EOV with the code of 1 channel (default the SMS). */
export function eov(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  otp: unknown,
  options: { origin?: string | null; channel?: EditChannel } = {},
): Promise<request.Response> {
  const { channel = 'sms', ...rest } = options;
  return eovBody(c, cookie, code, { channel, code: otp }, rest);
}

/** EOV with any body. */
export function eovBody(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  body: unknown,
  options: { origin?: string | null } = {},
): Promise<request.Response> {
  return call(c, 'post', EDIT_VERIFY(code), {
    ...(cookie === undefined ? {} : { cookie }),
    body,
    ...options,
  });
}

export function save(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  body: unknown,
  options: { origin?: string | null } = {},
): Promise<request.Response> {
  return call(c, 'post', EDIT(code), {
    ...(cookie === undefined ? {} : { cookie }),
    body,
    ...options,
  });
}

/** The 2 verification tokens of an edit: 1 of the SMS code and 1 of the e-mail code. */
export interface EditProof {
  smsToken: string;
  emailToken: string;
}

/** The token keys of E: a text gives the same text for both keys. */
function proofOf(token: string | EditProof): EditProof {
  return typeof token === 'string' ? { smsToken: token, emailToken: token } : token;
}

/** B1 of the test-case file: service_years 5 with the version and the 2 tokens. */
export function B1(token: string | EditProof, version = 1): JsonObject {
  return { version, changes: { service_years: 5 }, ...proofOf(token) };
}

/** The body of E with the changes. */
export function body(token: string | EditProof, changes: JsonObject, version = 1): JsonObject {
  return { version, changes, ...proofOf(token) };
}

const OTP_TEMPLATE: Record<EditChannel, string> = {
  sms: 'otp_application_edit_sms',
  email: 'otp_application_edit_email',
};

/** The OTP jobs of the edit of this test for 1 channel (the decrypted payloads), for a recipient
 *  (the end of the mobile number, or the e-mail address) or all. */
export async function editOtpJobs(
  w: ProfileWorld,
  channel: EditChannel,
  recipient?: string,
): Promise<{ recipient: string; code: string; templateCode: string }[]> {
  return (await w.jobPayloads())
    .filter((job) => job.templateCode === OTP_TEMPLATE[channel])
    .filter((job) => recipient === undefined || job.recipient.endsWith(recipient))
    .map((job) => ({
      recipient: job.recipient,
      code: job.variables.code ?? '',
      templateCode: job.templateCode,
    }));
}

/** The OTP SMS jobs of the edit of this test (the decrypted payloads), for a mobile number or all. */
export function editSmsJobs(
  w: ProfileWorld,
  mobile?: string,
): Promise<{ recipient: string; code: string; templateCode: string }[]> {
  return editOtpJobs(w, 'sms', mobile);
}

/** The OTP e-mail jobs of the edit of this test, for an e-mail address or all. */
export function editEmailJobs(
  w: ProfileWorld,
  email?: string,
): Promise<{ recipient: string; code: string; templateCode: string }[]> {
  return editOtpJobs(w, 'email', email);
}

/** The recipient of a channel. */
function recipientOf(who: { mobile: string; email: string }, channel: EditChannel): string {
  return channel === 'sms' ? who.mobile : who.email;
}

/** EO; the codes of the new OTP SMS job and the new OTP e-mail job (exactly 1 of each). */
export async function requestCodes(
  w: ProfileWorld,
  c: ApiApp,
  who: { mobile: string; email: string; cookie: string },
  code: string,
): Promise<Record<EditChannel, string>> {
  const channels: EditChannel[] = ['sms', 'email'];
  const before = new Map<EditChannel, Set<string>>();
  for (const channel of channels) {
    const jobs = await editOtpJobs(w, channel, recipientOf(who, channel));
    before.set(channel, new Set(jobs.map((job) => job.code)));
  }
  const res = await eo(c, who.cookie, code);
  expect(res.status, res.text).toBe(202);
  const codes: Partial<Record<EditChannel, string>> = {};
  for (const channel of channels) {
    const old = before.get(channel) ?? new Set<string>();
    const fresh = (await editOtpJobs(w, channel, recipientOf(who, channel))).filter(
      (job) => !old.has(job.code),
    );
    const sent = fresh[0]?.code;
    if (sent === undefined || fresh.length !== 1) throw new Error(`no new ${channel} OTP job`);
    codes[channel] = sent;
  }
  return { sms: codes.sms ?? '', email: codes.email ?? '' };
}

/** EO; the code of the new OTP SMS job (the e-mail job is checked by requestCodes). */
export async function requestCode(
  w: ProfileWorld,
  c: ApiApp,
  who: { mobile: string; email: string; cookie: string },
  code: string,
): Promise<string> {
  return (await requestCodes(w, c, who, code)).sms;
}

/** The verification token of an EOV answer. */
export function tokenOf(res: request.Response): string {
  expect(res.status, res.text).toBe(200);
  const token = (res.body as { verificationToken?: unknown }).verificationToken;
  if (typeof token !== 'string') throw new Error('no token');
  return token;
}

/** EO and an EOV for each channel with the code of its job: the 2 verification tokens. */
export async function editToken(
  w: ProfileWorld,
  c: ApiApp,
  who: { mobile: string; email: string; cookie: string },
  code: string,
): Promise<EditProof> {
  const codes = await requestCodes(w, c, who, code);
  const smsToken = tokenOf(await eov(c, who.cookie, code, codes.sms, { channel: 'sms' }));
  const emailToken = tokenOf(await eov(c, who.cookie, code, codes.email, { channel: 'email' }));
  return { smsToken, emailToken };
}

/** The text of an answer without its request ID (a random UUID can hold any digits by chance). */
export function textOf(res: request.Response): string {
  const id = res.headers['x-request-id'];
  return typeof id === 'string' && id.length > 0 ? res.text.split(id).join('') : res.text;
}

/** The status and the exact body { error, ...extra, requestId }. */
export function expectCode(
  res: request.Response,
  status: number,
  error: string,
  extra: JsonObject = {},
): void {
  expect(res.status, res.text).toBe(status);
  expect(res.body).toStrictEqual({ error, ...extra, requestId: res.headers['x-request-id'] });
}

/**
 * TC-R1-22-68: a refused answer has only the keys error, requestId and the extra key of its code;
 * the text holds no technical detail and no value of the test candidates.
 */
export function expectPlainError(res: request.Response, extraKey?: string): void {
  expect(res.status, res.text).toBeGreaterThanOrEqual(400);
  const keys = Object.keys(res.body as object).sort();
  expect(keys).toStrictEqual(
    ['error', 'requestId', ...(extraKey === undefined ? [] : [extraKey])].sort(),
  );
  const text = textOf(res);
  for (const word of ['stack', 'SQL', '_check', 'RITWIK', '1996', 'Kolkata']) {
    expect(text, word).not.toContain(word);
  }
  const fields = (res.body as { fields?: unknown }).fields;
  if (Array.isArray(fields)) {
    for (const item of fields as unknown[]) {
      if (typeof item === 'object' && item !== null) {
        expect(Object.keys(item)).not.toContain('value');
      }
    }
  }
}

/** The rows of a table of the edit in a drive database, as the superuser, ordered by id. */
export async function rowsOf(
  w: ProfileWorld,
  code: string,
  table: 'application_edit' | 'document_todo' | 'summary_outbox' | 'application_document',
): Promise<Row[]> {
  return withAdmin(w.pg, driveDb(code), async (c) => {
    switch (table) {
      case 'application_edit':
        return (await c.query<Row>('select * from public.application_edit order by id')).rows;
      case 'document_todo':
        return (
          await c.query<Row>('select * from public.document_todo order by application_id, kind')
        ).rows;
      case 'summary_outbox':
        return (await c.query<Row>('select * from public.summary_outbox order by id')).rows;
      case 'application_document':
        return (await c.query<Row>('select * from public.application_document order by id')).rows;
    }
  });
}

/** The state of the application of an account, set as the superuser with no trigger (a test seed,
 *  as setHoldStatus of hold-world.ts): held, cancelled or submitted. */
export async function setState(
  w: ProfileWorld,
  code: string,
  accountId: string,
  state: 'held' | 'cancelled' | 'submitted',
): Promise<void> {
  await w.pg.guardOff(driveDb(code), async (c) => {
    const result = await c.query(
      'update public.application set state = $2 where candidate_id = $1',
      [accountId, state],
    );
    if (result.rowCount !== 1) throw new Error('no application');
  });
}

/** Moves the application of an account to a version of the drive, as the corrigendum re-check of
 *  R1-54 will do (a test change as the database owner, no trigger). */
export async function moveApplication(
  w: ProfileWorld,
  code: string,
  accountId: string,
  version: number,
): Promise<void> {
  await w.pg.guardOff(driveDb(code), async (c) => {
    const result = await c.query(
      'update public.application set config_version = $2, rules_version = $3 where candidate_id = $1',
      [accountId, version, `${code}.v${String(version)}`],
    );
    if (result.rowCount !== 1) throw new Error('no application');
  });
}

/** Runs fn while a trigger of the drive database (made as the superuser) refuses each audit event
 *  application.edited (as withFailingAudit of submit-world.ts). */
export async function withFailingEditAudit<T>(
  w: ProfileWorld,
  code: string,
  fn: () => Promise<T>,
): Promise<T> {
  await withAdmin(w.pg, driveDb(code), async (client) => {
    await client.query(
      "create function public.t_r1_22_fail() returns trigger language plpgsql as $$ begin raise exception 'test'; end $$",
    );
    await client.query(
      "create trigger t_r1_22_fail before insert on public.audit_event for each row when (new.action = 'application.edited') execute function public.t_r1_22_fail()",
    );
  });
  try {
    return await fn();
  } finally {
    await withAdmin(w.pg, driveDb(code), async (client) => {
      await client.query('drop trigger if exists t_r1_22_fail on public.audit_event');
      await client.query('drop function if exists public.t_r1_22_fail()');
    });
  }
}

/** The row of the draft of an account in the drive database, as the superuser. */
export async function draftRowOf(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<Row | undefined> {
  return withAdmin(w.pg, driveDb(code), async (c) => {
    const result = await c.query<Row>(
      'select * from public.application_draft where candidate_id = $1',
      [accountId],
    );
    return result.rows[0];
  });
}

export { start };
