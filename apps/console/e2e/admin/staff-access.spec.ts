// The permission of the staff account pages (R1-106 Task 6, TC-R1-106-34, -35; design §16): only a
// super admin gets a page or a change, and a form token is good for 1 session, account and action.
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { staffTokenOf } from '../../lib/form-token.server';
import { expect, test } from './fixtures';
import { navLinks } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import {
  NO_ACCESS,
  REASON,
  STAFF_API,
  accountRow,
  accountRows,
  actionPath,
  openPage,
  sessionOf,
  staffPage,
  staffPath,
} from './staff-pages';
import type { World } from './world';

const EVIL = 'https://evil.example.test';
const CHANGES = [
  'staff.create',
  'staff.disable',
  'staff.enable',
  'staff.role_change',
  'staff.totp_reset',
  'staff.login_unlock',
  'staff.permission_grant',
  'staff.permission_revoke',
];

async function changesOf(world: World): Promise<unknown[]> {
  return (await world.auditEvents())
    .map((row) => row.action)
    .filter((action) => CHANGES.includes(String(action)));
}

// The disable form of the account, sent directly to the act route.
function sendDisable(
  request: APIRequestContext,
  id: string,
  token: string | undefined,
  origin = E2E_ORIGIN,
): Promise<APIResponse> {
  return request.post(`${actionPath(id, 'disable')}/act`, {
    headers: { origin },
    form: { reason: REASON, ...(token === undefined ? {} : { token }) },
    maxRedirects: 0,
  });
}

function sendCreate(request: APIRequestContext): Promise<APIResponse> {
  return request.post(STAFF_API, {
    headers: { origin: E2E_ORIGIN },
    data: {
      name: 'NEW ONE',
      email: 'new.one@prb.example.test',
      role: 'super_admin',
      reason: REASON,
    },
  });
}

// The path and query of the Location of a 303.
function locationOf(answer: APIResponse): string {
  const url = new URL(answer.headers().location ?? '', E2E_ORIGIN);
  return `${url.pathname}${url.search}`;
}

test('TC-R1-106-34 only a super admin gets the staff pages and the changes', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  for (const name of ['SA1', 'PA1', 'PU1', 'PU6'] as const) await world.seed(name);
  const pu6 = world.seeded('PU6');
  const paths = ['/staff', '/staff/new', staffPath(pu6.id), actionPath(pu6.id, 'disable')];
  const before = await accountRows(world);

  await test.step('SA1 has the menu item between the holds and the audit log', async () => {
    const page = await staffPage(browser, world, 'SA1');
    try {
      await openPage(page, '/staff');
      const items = (await navLinks(page).allInnerTexts()).map((text) => text.trim());
      // R1-105 adds the 2 menu items of the contact changes after the held applications, and
      // R1-114 the messages. R1-161 puts the master data in the group "Recruitment".
      expect(items.slice(-7)).toEqual([
        'Duplicate check',
        'Held applications',
        'Contact changes',
        'Contact change requests',
        'Messages',
        'Staff accounts',
        'Audit log',
      ]);
    } finally {
      await page.context().close();
    }
  });

  for (const name of ['PA1', 'PU1'] as const) {
    await test.step(`${name} gets 403`, async () => {
      const page = await staffPage(browser, world, name);
      try {
        for (const path of paths) {
          const answer = await page.goto(path);
          expect(answer?.status(), path).toBe(403);
          await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
          const html = await page.content();
          expect(html.includes(pu6.name), path).toBe(false);
          expect(html.includes(pu6.email), path).toBe(false);
        }
        await expect(navLinks(page).first()).toBeVisible();
        await expect(navLinks(page).filter({ hasText: 'Staff accounts' })).toHaveCount(0);

        // The token is good for the own session: the 403 is the answer of the admin group.
        const token = staffTokenOf(await sessionOf(page.request), pu6.id, 'disable');
        const sent = await sendDisable(page.request, pu6.id, token);
        expect(sent.status()).toBe(403);
        expect(await sent.text()).toContain(NO_ACCESS);
        expect((await sendCreate(page.request)).status()).toBe(403);
      } finally {
        await page.context().close();
      }
    });
  }

  await test.step('no session goes to the sign-in', async () => {
    const request = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
    try {
      for (const path of paths) {
        const answer = await request.get(path, { maxRedirects: 0 });
        expect(answer.status(), path).toBe(303);
        expect(locationOf(answer)).toBe(`/sign-in?returnTo=${encodeURIComponent(path)}`);
      }
      const sent = await sendDisable(request, pu6.id, undefined);
      expect(sent.status()).toBe(303);
      expect(locationOf(sent)).toBe(
        `/sign-in/ended?returnTo=${encodeURIComponent(staffPath(pu6.id))}`,
      );
      expect((await sendCreate(request)).status()).toBe(401);
    } finally {
      await request.dispose();
    }
  });

  expect(await accountRows(world)).toEqual(before);
  expect(await changesOf(world)).toEqual([]);
});

test('TC-R1-106-35 a form token of another session, account or action changes nothing', async ({
  world,
  playwright,
}) => {
  test.setTimeout(60_000);
  for (const name of ['SA1', 'SA2', 'PU1', 'PU6'] as const) await world.seed(name);
  const pu1 = world.seeded('PU1').id;
  const options = { baseURL: E2E_ORIGIN, userAgent: UA };
  const sa1 = await playwright.request.newContext(options);
  const sa2 = await playwright.request.newContext(options);
  try {
    await world.logIn({ request: sa1 }, 'SA1');
    await world.logIn({ request: sa2 }, 'SA2');
    const own = await sessionOf(sa1);
    const good = staffTokenOf(own, pu1, 'disable');
    const cases: readonly [string, string | undefined, string][] = [
      ['the token of SA2', staffTokenOf(await sessionOf(sa2), pu1, 'disable'), E2E_ORIGIN],
      ['the token for PU6', staffTokenOf(own, world.seeded('PU6').id, 'disable'), E2E_ORIGIN],
      ['the token for enable', staffTokenOf(own, pu1, 'enable'), E2E_ORIGIN],
      ['no token', undefined, E2E_ORIGIN],
      ['another origin', good, EVIL],
    ];
    for (const [name, token, origin] of cases) {
      const answer = await sendDisable(sa1, pu1, token, origin);
      expect(answer.status(), name).toBe(403);
      expect(await answer.text(), name).toContain(NO_ACCESS);
    }
    // Only the case with the good token goes to the admin group, which refuses the origin.
    const path = `${STAFF_API}/${pu1}/disable`;
    await expect
      .poll(async () => (await world.mRequests()).filter((request) => request.path === path))
      .toEqual([{ method: 'POST', path, status: 403 }]);
    expect((await accountRow(world, pu1))?.status).toBe('active');
    expect(await changesOf(world)).toEqual([]);
  } finally {
    await sa1.dispose();
    await sa2.dispose();
  }
});
