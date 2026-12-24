// The staff lock of a candidate account in the browser (R1-116, TC-R1-116-43 to -45, -47 and -49):
// only a super admin sees the state and the forms; the code step keeps the reason; an old form
// changes nothing. Also the accessibility of the page in the 3 themes at 1280 px and 320 px, and the
// form with the keyboard only.
import type { Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { displayCookies, expectNoAxeViolations, THEMES, V1280, V320 } from '../helpers';
import {
  ACCOUNTS,
  contactWorld,
  expectNoSecrets,
  field,
  NO_ACCESS,
  press,
  T0,
  urlsOf,
  valueOf,
} from './contact-world';
import { expect, test } from './fixtures';
import { signedIn, transitionsDone } from './helpdesk-pages';
import { helpdeskWorld } from './helpdesk-world';
import { E2E_ORIGIN } from './ports';
import type { World } from './world';

const SA1_NAME = 'RINA DAS';
const REASON = 'Taken over, ticket 7120';
const LOCK = 'Lock this account';
const UNLOCK = 'Unlock this account';
const LOCK_CONFIRM = 'I want to lock this account';
const UNLOCK_CONFIRM = 'I want to unlock this account';

const candidatePage = (id: string): string => `/contact-changes/candidates/${id}`;
const lockPage = (id: string): string => `${candidatePage(id)}/lock`;

async function send(page: Page, reason: string, confirm: string, button: string): Promise<void> {
  await field(page, 'Reason').fill(reason);
  await page.getByRole('checkbox', { name: confirm }).check();
  await press(page, button);
}

async function lockByPage(page: Page, id: string, reason = REASON): Promise<void> {
  await page.goto(lockPage(id));
  await send(page, reason, LOCK_CONFIRM, LOCK);
  await expect(page).toHaveURL(`${E2E_ORIGIN}${lockPage(id)}?notice=locked`);
}

const lockedAt = (world: World, id: string): Promise<unknown> =>
  world.central(async (c) => {
    const result = await c.query<{ staff_locked_at: Date | null }>(
      'select staff_locked_at from public.candidate_account where id = $1',
      [id],
    );
    return result.rows[0]?.staff_locked_at ?? null;
  });

test.afterEach(async ({ world }) => {
  await contactWorld(world).reset();
});

test('TC-R1-116-43 only a super admin sees the lock state, with the reason as text', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const reason = '<b>হারানো</b> ফোন'.normalize('NFC');
  const page = await signedIn(browser, world, 'SA1');
  try {
    const urls = urlsOf(page);
    await lockByPage(page, ids.A3, reason);

    await page.goto('/contact-changes');
    await page.getByLabel('Search by').selectOption({ label: 'Mobile number' });
    await field(page, 'Search text').fill(ACCOUNTS.A3.mobile);
    await press(page, 'Search');
    await page.getByRole('link', { name: 'Change contact details of WBPRB26R0000003' }).click();
    await expect(page).toHaveURL(`${E2E_ORIGIN}${candidatePage(ids.A3)}`);
    await expect(page.getByRole('heading', { level: 2, name: 'Account lock' })).toBeVisible();
    await expect(valueOf(page, 'Lock state')).toHaveText('Locked');
    await expect(valueOf(page, 'Locked since')).toHaveText('28 Dec 2026, 12:00 IST');
    await expect(valueOf(page, 'Locked by')).toHaveText(SA1_NAME);
    await expect(valueOf(page, 'Reason of the lock')).toHaveText(reason);
    // The contact change stays possible for a locked account.
    await expect(page.getByRole('button', { name: 'Open the request' })).toBeEnabled();
    await expectNoSecrets(world, urls.requests, [reason]);
  } finally {
    await page.context().close();
  }

  const other = await signedIn(browser, world, 'PA1');
  try {
    await other.goto(candidatePage(ids.A3));
    await expect(other.getByRole('button', { name: 'Open the request' })).toBeEnabled();
    const main = other.getByRole('main');
    await expect(main).not.toContainText(/lock/i);
    await expect(main).not.toContainText('হারানো');
    const answer = await other.goto(lockPage(ids.A3));
    expect(answer?.status()).toBe(403);
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
  } finally {
    await other.context().close();
  }
});

test('TC-R1-116-44 the lock needs a reason and a new code, and the code step keeps the reason', async ({
  browser,
  world,
  control,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.goto(candidatePage(ids.A1));
    await expect(valueOf(page, 'Lock state')).toHaveText('Not locked');
    await page.getByRole('main').getByRole('link', { name: LOCK, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account lock');
    await expect(page.getByText('The candidate gets no message.').first()).toBeVisible();
    await control.clock(T0 + 301_000);

    await press(page, LOCK);
    const summary = page.locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveText([
      'Enter the reason of the lock',
      'Confirm that you want to lock this account',
    ]);

    await send(page, REASON, LOCK_CONFIRM, LOCK);
    await expect(field(page, 'Code')).toBeFocused();
    const right = await world.code('SA1');
    await field(page, 'Code').fill(right === '000000' ? '000001' : '000000');
    await press(page, 'Check the code');
    await expect(summary).toBeFocused();
    expect(await lockedAt(world, ids.A1)).toBeNull();
    await field(page, 'Code').fill(await world.code('SA1'));
    await press(page, 'Check the code');
    await expect(
      page.getByRole('status').filter({ hasText: 'The code is correct.' }),
    ).toBeFocused();
    await expect(field(page, 'Reason')).toHaveValue(REASON);
    await press(page, LOCK);

    await expect(page).toHaveURL(`${E2E_ORIGIN}${lockPage(ids.A1)}?notice=locked`);
    await expect(page.getByRole('status')).toContainText('The candidate gets no message.');
    await expect(valueOf(page, 'Lock state')).toHaveText('Locked');
    await expect(valueOf(page, 'Reason of the lock')).toHaveText(REASON);
    expect(await lockedAt(world, ids.A1)).not.toBeNull();
  } finally {
    await page.context().close();
  }
});

test('TC-R1-116-45 1 unlock wins, and the old form tells that the account is not locked', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const first = await signedIn(browser, world, 'SA1');
  const second = await signedIn(browser, world, 'SA2');
  try {
    await lockByPage(first, ids.A1);
    await second.goto(lockPage(ids.A1));
    await expect(second.getByRole('button', { name: UNLOCK })).toBeEnabled();

    await field(first, 'Reason').fill('Contact values given back');
    await first.getByRole('checkbox', { name: UNLOCK_CONFIRM }).check();
    await first.getByRole('button', { name: UNLOCK, exact: true }).dblclick();
    await expect(first).toHaveURL(`${E2E_ORIGIN}${lockPage(ids.A1)}?notice=unlocked`);
    await expect(valueOf(first, 'Lock state')).toHaveText('Not locked');
    const notice = first.getByRole('status');
    await expect(notice).toContainText('The old password does not work.');
    await expect(notice).toContainText('password reset');
    expect(await world.auditEvents('account.staff_unlock')).toHaveLength(1);

    await send(second, 'Old form', UNLOCK_CONFIRM, UNLOCK);
    await expect(second).toHaveURL(`${E2E_ORIGIN}${lockPage(ids.A1)}?notice=not-locked`);
    await expect(second.getByRole('status')).toContainText('The account was not locked any more.');
    await expect(second.getByRole('heading', { level: 1 })).toHaveText('Account lock');
    expect(await world.auditEvents('account.staff_unlock')).toHaveLength(1);
  } finally {
    await first.context().close();
    await second.context().close();
  }
});

test('TC-R1-116-47 the form names a drive that closes soon, and the lock stays possible', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  // T0 + 36000 s.
  await helpdeskWorld(world).kpsi26Config({
    opensAt: '2026-12-01T10:00:00+05:30',
    closesAt: '2026-12-28T22:00:00+05:30',
  });
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.goto(lockPage(ids.A1));
    const main = page.getByRole('main');
    await expect(main).toContainText('A candidate with a locked account cannot submit');
    await expect(main.getByRole('listitem').filter({ hasText: 'closes' })).toContainText(
      'closes 28 Dec 2026, 22:00 IST',
    );
    await lockByPage(page, ids.A1);
    await expect(valueOf(page, 'Lock state')).toHaveText('Locked');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-116-49 no axe violation and no cut text in each state of the lock page', async ({
  browser,
  world,
  control,
}) => {
  test.setTimeout(300_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  await helpdeskWorld(world).kpsi26Config({
    opensAt: '2026-12-01T10:00:00+05:30',
    closesAt: '2026-12-28T22:00:00+05:30',
  });
  const page = await signedIn(browser, world, 'SA1');
  try {
    await lockByPage(page, ids.A2);
    await control.clock(T0 + 301_000);
    const states: readonly [string, () => Promise<void>][] = [
      [
        'the candidate page',
        async () => {
          await page.goto(candidatePage(ids.A2));
          await expect(valueOf(page, 'Lock state')).toHaveText('Locked');
        },
      ],
      [
        'the unlock form with the notice',
        async () => {
          await page.goto(`${lockPage(ids.A2)}?notice=locked`);
          await expect(page.getByRole('status')).toBeVisible();
        },
      ],
      [
        'the lock form with the errors',
        async () => {
          await page.goto(lockPage(ids.A1));
          await press(page, LOCK);
          await expect(page.locator('.rb-errsum')).toBeFocused();
        },
      ],
      [
        'the code step',
        async () => {
          await send(page, REASON, LOCK_CONFIRM, LOCK);
          await expect(field(page, 'Code')).toBeFocused();
        },
      ],
    ];
    for (const theme of THEMES) {
      await page.context().addCookies(displayCookies({ theme }));
      for (const viewport of [V1280, V320]) {
        await page.setViewportSize(viewport);
        for (const [name, open] of states) {
          await test.step(`${theme} ${String(viewport.width)} px: ${name}`, async () => {
            await open();
            await transitionsDone(page);
            await expectNoAxeViolations(page);
          });
        }
      }
    }
    await page.context().addCookies(displayCookies({ theme: 'light', size: '120' }));
    await page.setViewportSize(V320);
    for (const [name, open] of states) {
      await open();
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect.soft(wide, `${name}: a horizontal scroll`).toBe(false);
      expect.soft(await page.evaluate(findReflowProblems, V320.width), name).toEqual([]);
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-116-49 a super admin locks and unlocks an account with the keyboard only', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'SA1');
  const { keyboard } = page;
  async function tabTo(selector: string): Promise<void> {
    for (let index = 0; index < 60; index += 1) {
      await keyboard.press('Tab');
      const focus = await page.evaluate((sel) => {
        const active = document.activeElement;
        if (active === null || active === document.body) return null;
        return { found: active.matches(sel), outline: getComputedStyle(active).outlineWidth };
      }, selector);
      expect(focus?.outline, `the focus on the way to ${selector}`).toBe('3px');
      if (focus?.found === true) return;
    }
    throw new Error(`the focus did not reach ${selector}`);
  }
  try {
    await page.goto(lockPage(ids.A1));
    await expect(page.getByRole('button', { name: LOCK, exact: true })).toBeEnabled();
    await tabTo('#contact-reason');
    await keyboard.type(REASON);
    await tabTo('#confirm');
    await keyboard.press('Space');
    await tabTo('main button[type=submit]');
    await keyboard.press('Enter');
    await expect(page).toHaveURL(`${E2E_ORIGIN}${lockPage(ids.A1)}?notice=locked`);
    await expect(page.getByRole('status')).toBeFocused();
    expect(await lockedAt(world, ids.A1)).not.toBeNull();

    await expect(page.getByRole('button', { name: UNLOCK, exact: true })).toBeEnabled();
    await tabTo('#contact-reason');
    await keyboard.type(REASON);
    await tabTo('#confirm');
    await keyboard.press('Space');
    await tabTo('main button[type=submit]');
    await keyboard.press('Enter');
    await expect(page).toHaveURL(`${E2E_ORIGIN}${lockPage(ids.A1)}?notice=unlocked`);
    await expect(page.getByRole('status')).toBeFocused();
    expect(await lockedAt(world, ids.A1)).toBeNull();
  } finally {
    await page.context().close();
  }
});
