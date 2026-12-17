// The log rule of the helpdesk (R1-25 Task 12, TC-R1-25-58): after the flow of TC-R1-25-34
// through the console (a search of each kind, each detail, each file open) and the failing search
// requests of TC-R1-25-29 and -33, no line of the log of M or of the console log has a candidate
// value, a session token, a form token, a value of a FILES_S3_* or AADHAAR_ENC_* setting, a key of
// a file or the host of the store with a query. The request log line of the search has the path
// and no body. The test starts with hd.reset() and ends with it too (helpdesk-world.ts).
import type { APIRequestContext } from '@playwright/test';
import { expect, test } from './fixtures';
import { setting } from './candidate-seed';
import { NO_REDIRECT, cookieOf, pageToken, searchOf, session } from './helpdesk-pages';
import {
  CANDIDATE_VALUES,
  FILE_BYTES,
  M_HELPDESK,
  SEARCH_ROUTE,
  helpdeskWorld,
  type HIds,
} from './helpdesk-world';
import { E2E_ORIGIN } from './ports';
import type { Row, SeedName } from './world';

test.afterEach(async ({ world }) => {
  await helpdeskWorld(world).reset();
});

// The searches of each kind (H1, H2 and H3 of HW).
const SEARCHES: readonly Record<string, string>[] = [
  { kind: 'application_no', value: 'KS26000001' },
  { kind: 'application_no', value: 'WC26000007' },
  { kind: 'registration_no', value: 'WBPRB26R0000001' },
  { kind: 'mobile', value: '98765 43210' },
  { kind: 'mobile', value: '9830000002' },
  { kind: 'email', value: 'ananya.mondal@example.com' },
  { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '2003-08-14' },
  { kind: 'name_dob', value: 'রহিম শেখ', dateOfBirth: '1998-05-02' },
];

// The failing bodies of TC-R1-25-29 (a name search with a missing or bad part).
const FAILING_29: readonly Record<string, string>[] = [
  { kind: 'name_dob', value: 'ANANYA MONDAL' },
  { kind: 'name_dob', dateOfBirth: '2003-08-14' },
  { kind: 'name_dob', value: 'A', dateOfBirth: '2003-08-14' },
  { kind: 'name_dob', value: '%', dateOfBirth: '2003-08-14' },
  { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '2003-02-29' },
  { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '' },
  { kind: 'name_dob', value: 'আ'.repeat(101), dateOfBirth: '2003-08-14' },
];

// The failing bodies of TC-R1-25-33 (with the form token; the raw texts with no token).
function failing33(token: string): readonly unknown[] {
  return [
    { token, kind: 'aadhaar', value: '234567890124' },
    { token, kind: 'MOBILE', value: '9876543210' },
    { token, kind: 'mobile', value: '9876543210', dateOfBirth: '2003-08-14' },
    { token, kind: 'mobile', value: '9876543210', sort: 'name' },
    { token, kind: 'mobile', value: '9876543210', table: 'candidate_account' },
    { token, kind: 'mobile', value: 9876543210 },
    ['mobile', '9876543210'],
    { token, kind: 'mobile', value: '9876543210', limit: 1000 },
  ];
}

const RAW_33 = (token: string): readonly string[] => [
  `{"token":"${token}","kind":"mobile","kind":"email","value":"9876543210"}`,
  JSON.stringify({ token, kind: 'mobile', value: '9876543210', pad: 'x'.repeat(1025) }),
  'kind=mobile&value=9876543210',
];

// The files of HW that a caller can see (TC-R1-25-34): H1 in kpsi26 and H2 in wbpc26.
const FILES: readonly [string, string][] = [
  ['kpsi26', 'photo'],
  ['kpsi26', 'signature'],
  ['kpsi26', 'document.madhyamik_admit'],
];

// 1 caller: each search, each detail and each file open, then the failing requests.
async function flow(
  context: APIRequestContext,
  ids: HIds,
  files: readonly [string, string, string][],
): Promise<string> {
  const token = await pageToken(context);
  for (const body of SEARCHES) {
    const res = await searchOf(context, { token, ...body });
    expect([200, 403], JSON.stringify(body)).toContain(res.status());
    await res.body();
  }
  for (const id of Object.values(ids)) {
    const res = await context.get(`/helpdesk/candidates/${id}`, NO_REDIRECT);
    expect([200, 404], id).toContain(res.status());
    await res.body();
  }
  for (const [id, driveCode, slot] of files) {
    const res = await context.get(
      `/helpdesk/candidates/${id}/files/${driveCode}/${slot}`,
      NO_REDIRECT,
    );
    expect([303, 403], `${driveCode} ${slot}`).toContain(res.status());
    await res.body();
  }
  for (const body of FAILING_29) {
    const res = await searchOf(context, { token, ...body });
    expect(res.status(), JSON.stringify(body)).toBe(400);
    await res.body();
  }
  // The console sends only the checked body to M: a body of TC-R1-25-33 with an extra key or a
  // key of another kind can give 200 there; none gives 500.
  for (const body of failing33(token)) {
    const res = await searchOf(context, body);
    expect(res.status(), JSON.stringify(body)).toBeLessThan(500);
    await res.body();
  }
  for (const text of RAW_33(token)) {
    const res = await context.post(SEARCH_ROUTE, {
      data: text,
      headers: { origin: E2E_ORIGIN, 'content-type': 'application/json' },
      ...NO_REDIRECT,
    });
    expect(res.status(), text.slice(0, 40)).toBeLessThan(500);
    await res.body();
  }
  return token;
}

function hexAndBase64(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes);
  const hex = buffer.toString('hex');
  const base64 = buffer.toString('base64');
  const middle = Math.floor(buffer.length / 2);
  const part = buffer.subarray(middle, middle + 24);
  return [
    hex.slice(0, 32),
    base64.slice(0, 32),
    part.toString('hex'),
    part.toString('base64').slice(0, 28),
  ];
}

test('TC-R1-25-58 no log line of M or of the console has a candidate value, a token, a secret or a file key', async ({
  world,
  playwright,
}) => {
  test.setTimeout(240_000);
  const hd = helpdeskWorld(world);
  await hd.reset();
  const ids = await hd.hw();
  await hd.profiles(ids);
  const seededFiles = await hd.files(ids);
  await hd.kpsi26Config();

  const callers: readonly SeedName[] = ['SA1', 'PU1', 'PU6'];
  const forbidden = new Set<string>([
    // "No candidate value": files/ is a part of the path of the link route; the object keys of the
    // files are checked instead (as apps/api/test/helpdesk-audit.test.ts).
    ...CANDIDATE_VALUES.filter((value) => value !== 'files/'),
    '9830000002',
    'রহিম শেখ'.normalize('NFC'),
    '1998-05-02',
    '@example.com',
    ...seededFiles.map((file) => file.objectKey),
    ...[FILE_BYTES.FP(), FILE_BYTES.FS(), FILE_BYTES.FD()].flatMap(hexAndBase64),
    // The values of the settings FILES_S3_* and AADHAAR_ENC_* of M (the key ID k1 alone is 2
    // characters; its key material is checked).
    setting('PRB_E2E_FILES_BUCKET'),
    setting('PRB_E2E_FILES_ENDPOINT'),
    setting('PRB_E2E_FILES_PUBLIC_ENDPOINT'),
    setting('PRB_E2E_FILES_ACCESS_KEY_ID'),
    setting('PRB_E2E_FILES_SECRET_ACCESS_KEY'),
    setting('PRB_E2E_AADHAAR_KEYS'),
    ...setting('PRB_E2E_AADHAAR_KEYS')
      .split(',')
      .map((entry) => entry.slice(entry.indexOf(':') + 1)),
  ]);
  const storeHosts = [
    new URL(setting('PRB_E2E_FILES_ENDPOINT')).host,
    new URL(setting('PRB_E2E_FILES_PUBLIC_ENDPOINT')).host,
  ];

  for (const name of callers) {
    const context = await session(world, playwright, name);
    try {
      forbidden.add(await cookieOf(context));
      const files: [string, string, string][] = [
        ...FILES.map(([driveCode, slot]): [string, string, string] => [ids.H1, driveCode, slot]),
        [ids.H2, 'wbpc26', 'photo'],
      ];
      forbidden.add(await flow(context, ids, files));
    } finally {
      await context.dispose();
    }
  }
  // Each flow wrote link events (the files were opened).
  expect((await hd.linkEvents()).length).toBeGreaterThanOrEqual(4);

  const mLines: Row[] = await world.mLog();
  const consoleLines = await world.consoleLog();
  expect(mLines.length).toBeGreaterThan(0);
  const texts: [string, string][] = [
    ...mLines.map((line): [string, string] => ['M', JSON.stringify(line)]),
    ...consoleLines.map((line): [string, string] => ['console', line]),
  ];
  // A store host followed by a query (a "?" before the next quote or white space): a signed link.
  const hasQuery = (text: string, host: string): boolean => {
    for (let at = text.indexOf(host); at !== -1; at = text.indexOf(host, at + 1)) {
      const rest = text.slice(at + host.length);
      const end = rest.search(/["\s]/);
      if ((end === -1 ? rest : rest.slice(0, end)).includes('?')) return true;
    }
    return false;
  };
  // The message of a failure names the index of the value, never the value (it can be a secret).
  const values = [...forbidden];
  for (const [source, text] of texts) {
    const lower = text.toLowerCase();
    for (const [index, value] of values.entries()) {
      expect(
        lower.includes(value.toLowerCase()),
        `${source} log has forbidden value #${String(index)}`,
      ).toBe(false);
    }
    for (const host of storeHosts) {
      expect(hasQuery(text, host), `${source} log has the store host with a query`).toBe(false);
    }
    expect(text.includes('X-Amz-'), `${source} log has a signed link`).toBe(false);
  }

  // The request log lines of the search: the path only, no body.
  const searchLines = mLines.filter(
    (line) => (line.req as { path?: string } | undefined)?.path === `${M_HELPDESK}/search`,
  );
  expect(searchLines.length).toBeGreaterThan(0);
  for (const line of searchLines) {
    const req = line.req as Record<string, unknown>;
    expect(req.body, 'req.body').toBeUndefined();
    expect(line.body, 'body').toBeUndefined();
    expect(JSON.stringify(line).includes('"value"'), 'a value key').toBe(false);
  }
});
