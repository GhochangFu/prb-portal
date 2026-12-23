// The world of the contact change tests of the console (R1-105 Task 15): the accounts A1 to A3 of
// "Shared data" of the test-case file, the clock of M at T0, the requests of the list, and the
// check of the secrets. Test support (no test). reset() makes the start of each test: no
// candidate, no request, the registration numbers start again at 1 (so A1 is WBPRB26R0000001).
import { randomUUID } from 'node:crypto';
import { insertAccount } from '@prb/accounts';
import { withAudit } from '@prb/audit';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { asApp, SEED_CONTEXT, seedHash } from './candidate-seed';
import { control } from './control';
import { helpdeskWorld } from './helpdesk-world';
import { E2E_ORIGIN } from './ports';
import type { Row, World } from './world';

export const T0 = Date.parse('2026-12-28T06:30:00.000Z');
export const N1 = '9876511111';
export const E1 = 'new.a1@example.test';
export const PROOF = 'WB-REF-77812';
export const REASON = 'Phone lost, ticket 4411';
export const NO_ACCESS = 'You do not have access to this page';

export type AName = 'A1' | 'A2' | 'A3';
export const ACCOUNTS = {
  A1: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500001',
    email: 'a1@example.test',
  },
  A2: {
    name: 'SHAIKH RAHMAN',
    dateOfBirth: '1999-01-15',
    mobile: '9876500002',
    email: 'a2@example.test',
  },
  A3: {
    name: 'রহিম শেখ'.normalize('NFC'),
    dateOfBirth: '1998-05-02',
    mobile: '9876500003',
    email: 'a3@example.test',
  },
} as const;

/** The texts that no URL and no log line may have (TC-R1-105-63). */
export const SECRETS: readonly string[] = [
  ...Object.values(ACCOUNTS).flatMap((a) => [a.name, a.dateOfBirth, a.mobile, a.email]),
  N1,
  E1,
  PROOF,
  REASON,
  'WBPRB26R000000',
];

export interface ContactE2e {
  reset(): Promise<void>;
  /** The accounts A1, A2 and A3, in this order. */
  accounts(): Promise<Record<AName, string>>;
  /** The rows of contact_request, the oldest first. */
  rows(): Promise<Row[]>;
}

export function contactWorld(world: World): ContactE2e {
  return {
    async reset() {
      await helpdeskWorld(world).reset();
      await control.clock(T0);
    },
    async accounts() {
      const now = new Date(await control.now());
      const passwordHash = await seedHash();
      return asApp(async (db) => {
        const ids: Record<AName, string> = { A1: '', A2: '', A3: '' };
        for (const name of ['A1', 'A2', 'A3'] as const) {
          const id = randomUUID();
          await withAudit(db, { ...SEED_CONTEXT, objectId: id }, (trx) =>
            insertAccount(trx, { id, ...ACCOUNTS[name], passwordHash, now }),
          );
          ids[name] = id;
        }
        return ids;
      });
    },
    rows: () =>
      world.central(async (c) => {
        const result = await c.query<Row>(
          'select * from public.contact_request order by requested_at, id',
        );
        return result.rows;
      }),
  };
}

/** 1 request made with the admin group. Gives the ID. */
export async function createRequest(
  context: APIRequestContext,
  body: Record<string, string>,
): Promise<string> {
  const res = await context.post('/admin/v1/contact-requests', {
    headers: { origin: E2E_ORIGIN },
    data: {
      proofKind: 'madhyamik_admit',
      proofReference: PROOF,
      reason: REASON,
      ...body,
    },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

/** Records each URL of the page: the pages (the main frame) and all the requests. */
export function urlsOf(page: Page): { pages: string[]; requests: string[] } {
  const urls: { pages: string[]; requests: string[] } = { pages: [], requests: [] };
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) urls.pages.push(frame.url());
  });
  page.on('request', (request) => urls.requests.push(request.url()));
  return urls;
}

/** TC-R1-105-63 (console): no request URL and no line of the 2 logs has a secret. */
export async function expectNoSecrets(
  world: World,
  requests: readonly string[],
  more: readonly string[] = [],
): Promise<void> {
  const text = [
    ...requests.map((url) => decodeURIComponent(url)),
    ...(await world.consoleLog()),
    ...(await world.mLog()).map((line) => JSON.stringify(line)),
  ].join('\n');
  for (const secret of [...SECRETS, ...more]) expect(text, secret).not.toContain(secret);
}

export function field(page: Page, name: string): Locator {
  return page.getByRole('textbox', { name, exact: true });
}

/** Selects the button of the page after the hydration (it is disabled before). */
export async function press(page: Page, name: string): Promise<void> {
  const button = page.getByRole('main').getByRole('button', { name, exact: true });
  await expect(button).toBeEnabled();
  await button.click();
}

/** The value of the row with the label in the lists of the page. */
export function valueOf(page: Page, label: string): Locator {
  return page
    .locator('main dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');
}
