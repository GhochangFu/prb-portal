// The accessibility of the contact change pages of the console (R1-105 Task 16, TC-R1-105-87): axe
// on each page and state in the 3 themes at 1280 px and 320 px, the reflow with text of 120 %, and
// the form with the keyboard only.
import type { Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { displayCookies, expectNoAxeViolations, THEMES, V1280, V320 } from '../helpers';
import {
  ACCOUNTS,
  contactWorld,
  createRequest,
  E1,
  field,
  fillRequest,
  N1,
  press,
  PROOF,
  REASON,
  T0,
  type AName,
} from './contact-world';
import { expect, test } from './fixtures';
import { signedIn, transitionsDone } from './helpdesk-pages';

const SEND = 'Open the request';
const LIST = '/contact-changes/requests';

type State = readonly [string, () => Promise<void>];

test.afterEach(async ({ world }) => {
  await contactWorld(world).reset();
});

// The pages of a PRB admin. The requests are made 1 time, before the states: A1 has none, A2 has 1.
function adminStates(page: Page, ids: Record<AName, string>): readonly State[] {
  const form = `/contact-changes/candidates/${ids.A1}`;
  return [
    [
      'the finder',
      async () => {
        await page.goto('/contact-changes');
        await press(page, 'Search');
        await expect(page.locator('.rb-errsum')).toBeFocused();
      },
    ],
    [
      'the results of the finder',
      async () => {
        await page.goto('/contact-changes');
        await page.getByLabel('Search by').selectOption({ label: 'Mobile number' });
        await field(page, 'Search text').fill(ACCOUNTS.A1.mobile);
        await press(page, 'Search');
        await expect(page.getByRole('heading', { level: 2, name: 'Results' })).toBeFocused();
      },
    ],
    [
      'the form with the wait',
      async () => {
        await page.goto(form);
        await fillRequest(page, N1, E1);
        await expect(page.getByText(/must wait 24 hours/)).toBeVisible();
      },
    ],
    [
      'the form with the errors',
      async () => {
        await page.goto(form);
        await page.getByRole('radio', { name: 'Both', exact: true }).check();
        await press(page, SEND);
        await expect(page.locator('.rb-errsum')).toBeFocused();
      },
    ],
    [
      'the code step',
      async () => {
        await page.goto(form);
        await fillRequest(page, N1);
        await press(page, SEND);
        await expect(field(page, 'Code')).toBeFocused();
      },
    ],
    [
      'the code step with an error',
      async () => {
        await press(page, 'Check the code');
        await expect(page.locator('.rb-errsum')).toBeFocused();
      },
    ],
    [
      'the history',
      async () => {
        await page.goto(`/contact-changes/candidates/${ids.A2}`);
        await expect(page.getByText('This candidate has an open request.')).toBeVisible();
      },
    ],
  ];
}

// The pages of a super admin.
function reviewStates(page: Page, request: string): readonly State[] {
  return [
    [
      'the list',
      async () => {
        await page.goto(LIST);
        await expect(page.getByRole('row').filter({ hasText: 'Both lost' })).toHaveCount(1);
      },
    ],
    [
      '1 request',
      async () => {
        await page.goto(`${LIST}/${request}`);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contact change request');
      },
    ],
    [
      '1 request with the errors of the cancel',
      async () => {
        await press(page, 'Cancel this request');
        await expect(page.locator('.rb-errsum')).toBeFocused();
      },
    ],
  ];
}

test('TC-R1-105-87 no axe violation and no cut text in each state of the console pages', async ({
  browser,
  world,
  control,
}) => {
  // 10 states in 3 themes and 2 widths: 60 runs of axe.
  test.setTimeout(600_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const staff = await signedIn(browser, world, 'PA1');
  const admin = await signedIn(browser, world, 'SA1');
  const request = await createRequest(staff.context().request, {
    candidateId: ids.A2,
    lost: 'both',
    newMobile: N1,
    newEmail: E1,
  });
  // The second factor is old: a send shows the code step, and no state changes the data.
  await control.clock(T0 + 301_000);
  try {
    for (const [page, states] of [
      [staff, adminStates(staff, ids)],
      [admin, reviewStates(admin, request)],
    ] as const) {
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
    }
    expect((await contact.rows()).map((row) => row.state)).toEqual(['waiting']);
  } finally {
    await staff.context().close();
    await admin.context().close();
  }
});

test('TC-R1-105-87 a PRB admin opens a request with the keyboard only', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'PA1');
  const { keyboard } = page;
  // Tab until the focus is on the element. Each element on the way has a visible outline.
  async function tabTo(selector: string): Promise<void> {
    for (let index = 0; index < 60; index += 1) {
      await keyboard.press('Tab');
      const focus = await page.evaluate((sel) => {
        const active = document.activeElement;
        if (active === null || active === document.body) return null;
        return { found: active.matches(sel), outline: getComputedStyle(active).outlineWidth };
      }, selector);
      expect(focus, `the focus after Tab ${String(index + 1)} to ${selector}`).not.toBeNull();
      expect(focus?.outline, selector).toBe('3px');
      if (focus?.found === true) return;
    }
    throw new Error(`the focus did not reach ${selector}`);
  }
  try {
    await page.goto(`/contact-changes/candidates/${ids.A1}`);
    await expect(page.getByRole('button', { name: SEND, exact: true })).toBeEnabled();
    await tabTo('#contact-lost');
    await keyboard.press('Space');
    await expect(page.getByRole('radio', { name: 'Mobile number', exact: true })).toBeChecked();
    await tabTo('#contact-new-mobile');
    await keyboard.type(N1);
    await tabTo('#contact-proof-kind');
    await keyboard.press('ArrowDown');
    await expect(page.getByLabel('Proof that you checked')).toHaveValue('madhyamik_admit');
    await tabTo('#contact-proof-reference');
    await keyboard.type(PROOF);
    await tabTo('#contact-reason');
    await keyboard.type(REASON);
    await tabTo('main button[type=submit]');
    await keyboard.press('Space');
    await expect(page.getByRole('heading', { name: 'The request is open' })).toBeFocused();
    expect(await contact.rows()).toHaveLength(1);
  } finally {
    await page.context().close();
  }
});
