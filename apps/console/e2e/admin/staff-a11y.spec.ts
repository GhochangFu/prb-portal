// Accessibility of the staff account pages (R1-106 Task 6, TC-R1-106-36, -37): axe in each theme, a
// disable and a create with the keyboard only, and the reflow at 375 and 320 px with the longest
// name and e-mail address. No assertion message has a first password.
import type { Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { displayCookies, expectNoAxeViolations, THEMES, V1280, type Theme } from '../helpers';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';
import {
  BUTTONS,
  NEW,
  REASON,
  REASON_FIELD,
  accountUrl,
  actionPath,
  control,
  countOf,
  createdBy,
  fillNew,
  hasFocus,
  noticeOf,
  openPage,
  showsText,
  staffPage,
  staffPath,
  submitNew,
  timesShown,
} from './staff-pages';
import type { World } from './world';

interface Focused {
  tag: string;
  field: string; // the attribute name of a form control
  name: string;
  outlineWidth: string;
  outlineStyle: string;
}

// The focused element: its name (the aria-label, the first text of its label, or its text) and its
// outline (the pattern of duplicates-a11y.spec.ts).
function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) {
      return { tag: 'body', field: '', name: '', outlineWidth: '', outlineStyle: '' };
    }
    // The first password never goes into a message.
    const secret = element.matches('code') || element.querySelector('main code') !== null;
    const label = (element as HTMLInputElement).labels?.item(0) ?? null;
    const name = (
      (secret ? 'the first password' : element.getAttribute('aria-label')) ??
      (label === null ? null : (label.firstChild?.textContent ?? label.textContent)) ??
      element.textContent
    )
      .replace(/\s+/g, ' ')
      .trim();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      field: element.getAttribute('name') ?? '',
      name,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
    };
  });
}

// Presses Tab until the target has the focus: { field } is the attribute name of a form control,
// { name } the accessible name. Each focused control on the way has a visible focus and a name.
async function tabTo(page: Page, target: { field: string } | { name: string }): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    const element = await focused(page);
    if (element.tag !== 'body') {
      expect(element.name, element.tag).not.toBe('');
      expect(Number.parseFloat(element.outlineWidth), element.name).toBeGreaterThanOrEqual(2);
      expect(element.outlineStyle, element.name).not.toBe('none');
    }
    seen.push(element.name);
    if ('field' in target ? element.field === target.field : element.name === target.name) return;
  }
  throw new Error(`no focus on ${JSON.stringify(target)} after: ${seen.join(' | ')}`);
}

// The theme of the "created" screen, as the root layout writes it for the cookie prb_theme. The
// theme button of the shell loads the page again, and a reload cannot show this screen again (the
// pattern of a11y.spec.ts). The last step of the test selects the real button.
async function showTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((value) => {
    if (value === 'light') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', value);
  }, theme);
  // The buttons have a colour transition of 0.15 s: axe reads the colours at its end.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
}

// The pages of TC-R1-106-36 for 1 account (each with a text that shows when it is ready); the
// "created" screen is a step of its own.
function pagesOf(id: string): readonly [string, string][] {
  return [
    ['/staff', 'Staff accounts'],
    [staffPath(id), BUTTONS.disable],
    [actionPath(id, 'grant'), 'Continue'],
    [`${actionPath(id, 'grant')}?code=verification.work`, REASON_FIELD],
    [`${actionPath(id, 'disable')}?error=reason_required`, 'Enter a reason'],
    ['/staff/new', NEW.submit],
  ];
}

async function open(page: Page, path: string, text: string): Promise<void> {
  await openPage(page, path);
  await expect(page.locator('main').getByText(text).first(), path).toBeVisible();
}

test('TC-R1-106-36 axe finds nothing, and a disable and a create work with the keyboard only', async ({
  browser,
  world,
}) => {
  // 7 pages in 3 themes: 21 runs of axe.
  test.setTimeout(240_000);
  await world.seed('SA1');
  const { id } = await world.seed('PU1');
  const page = await staffPage(browser, world, 'SA1');
  const context = page.context();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: E2E_ORIGIN });
  const summary = page.locator('.rb-errsum');
  try {
    for (const theme of THEMES) {
      await context.addCookies(displayCookies({ theme }));
      for (const [path, text] of pagesOf(id)) {
        await test.step(`${theme} ${path}`, async () => {
          await open(page, path, text);
          if (theme !== 'light') {
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          }
          await expectNoAxeViolations(page);
        });
      }
    }
    await context.addCookies(displayCookies({ theme: 'light' }));

    await test.step('the disable of PU1 with the keyboard only', async () => {
      await openPage(page, staffPath(id));
      await tabTo(page, { name: BUTTONS.disable });
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(actionPath(id, 'disable'));
      // An empty reason: the focus goes to the summary, and its link goes to the field.
      await tabTo(page, { name: BUTTONS.disable });
      await page.keyboard.press('Enter');
      await expect(summary).toBeFocused();
      await tabTo(page, { name: 'Enter a reason' });
      await page.keyboard.press('Enter');
      await expect(control(page, 'reason')).toBeFocused();
      await page.keyboard.type(REASON);
      await tabTo(page, { name: BUTTONS.disable });
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(accountUrl(id, 'notice', 'disabled'));
      await expect(noticeOf(page)).toBeFocused();
    });

    await test.step('the create with the keyboard only', async () => {
      await open(page, '/staff/new', NEW.submit);
      await tabTo(page, { name: NEW.submit });
      await page.keyboard.press('Enter');
      await expect(summary).toBeFocused();
      await expect(summary.getByRole('link')).toHaveText([
        'Enter a name of 1 to 200 characters',
        'Enter a correct e-mail address',
        'Select a role',
        'Enter a reason',
      ]);
      await tabTo(page, { name: 'Enter a name of 1 to 200 characters' });
      await page.keyboard.press('Enter');
      await expect(control(page, 'name')).toBeFocused();
      await page.keyboard.type('NEW ONE');
      await tabTo(page, { field: 'email' });
      await page.keyboard.type('new.one@prb.example.test');
      await tabTo(page, { field: 'role' });
      const role = control(page, 'role');
      for (let i = 0; i < 5 && (await role.inputValue()) !== 'prb_user'; i += 1) {
        await page.keyboard.press('ArrowDown');
      }
      await expect(role).toHaveValue('prb_user');
      await tabTo(page, { field: 'reason' });
      await page.keyboard.type(REASON);
      await tabTo(page, { name: NEW.submit });
      const created = await createdBy(page, () => page.keyboard.press('Enter'));
      const heading = page.getByRole('heading', { name: NEW.created, exact: true });
      await hasFocus(heading);
      for (const theme of THEMES) {
        await test.step(`${theme} the created screen`, async () => {
          await showTheme(page, theme);
          await expectNoAxeViolations(page);
        });
      }
      expect(await timesShown(page, created.initialPassword)).toBe(1);
      await hasFocus(heading);
      await tabTo(page, { name: NEW.copy });
      await page.keyboard.press('Enter');
      // The result is in a live region.
      await countOf(noticeOf(page).filter({ hasText: NEW.copied }), 1);

      // The warning says it: a change of the display settings loads the page again, and then the
      // first password is gone.
      await showsText(
        page,
        'Copy it before you load the page again or change the display settings',
      );
      const theme = page.getByRole('button', { name: 'Dark', exact: true });
      if (!(await theme.isVisible())) {
        await page.getByRole('button', { name: 'Display', exact: true }).click();
      }
      await theme.click();
      await control(page, 'name').waitFor();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      expect((await page.content()).includes(created.initialPassword)).toBe(false);
    });
  } finally {
    await context.close();
  }
});

const LONG_NAME = 'W'.repeat(200);
const LONG_EMAIL = `${'w'.repeat(64)}@${'d'.repeat(176)}.example.test`;

// PU1 with the longest name and e-mail address and the 4 grants of TC-R1-106-18 (PU1 has the grant
// helpdesk.search in kpsi26). No row goes through a trigger (a start state).
async function longAccount(world: World): Promise<string> {
  const { id } = await world.seed('PU1');
  await world.central(async (client) => {
    await client.query('set session_replication_role = replica');
    await client.query(
      'update public.staff_account set name = $2, email = $3 where id = $1::uuid',
      [id, LONG_NAME, LONG_EMAIL],
    );
    await client.query(
      "insert into public.staff_permission_grant (id, account_id, code, drive_code, board_code, venue_code, granted_at) values (gen_random_uuid(), $1::uuid, 'verification.work', 'kpc26', 'B1', null, now()), (gen_random_uuid(), $1::uuid, 'interview.marks', 'kpc26', null, 'V1', now()), (gen_random_uuid(), $1::uuid, 'duplicate.check', null, null, null, now())",
      [id],
    );
  });
  return id;
}

// The number of elements that show the text, and of those that cut it: an ellipsis, or a box that
// hides its overflow. The numbers only: the text can be a first password.
function shownAndCut(page: Page, text: string): Promise<{ shown: number; cut: number }> {
  return page.evaluate((value) => {
    const holders = Array.from(document.querySelectorAll('main *')).filter(
      (element) =>
        element.checkVisibility() &&
        element.textContent.includes(value) &&
        !Array.from(element.children).some((child) => child.textContent.includes(value)),
    );
    const cuts = (element: Element): boolean => {
      for (let box: Element | null = element; box !== null; box = box.parentElement) {
        const style = getComputedStyle(box);
        if (style.textOverflow === 'ellipsis') return true;
        const hides = ['hidden', 'clip'].includes(style.overflowX);
        if (hides && box.scrollWidth > box.clientWidth) return true;
      }
      return false;
    };
    return { shown: holders.length, cut: holders.filter(cuts).length };
  }, text);
}

test('TC-R1-106-37 at 375 and 320 px nothing is cut off', async ({ browser, world }) => {
  test.setTimeout(120_000);
  expect(LONG_EMAIL).toHaveLength(254);
  await world.seed('SA1');
  const id = await longAccount(world);
  const page = await staffPage(browser, world, 'SA1');
  const reflow = async (label: string, width: number): Promise<void> => {
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits, `${label} ${String(width)}`).toBe(true);
    expect(await page.evaluate(findReflowProblems, width), label).toEqual([]);
  };
  try {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const [path, text] of pagesOf(id)) {
        await test.step(`${String(width)} ${path}`, async () => {
          await open(page, path, text);
          await reflow(path, width);
          for (const value of [LONG_NAME, LONG_EMAIL]) {
            const { shown, cut } = await shownAndCut(page, value);
            if (path === '/staff' || path === staffPath(id)) expect(shown).toBeGreaterThan(0);
            expect(cut, path).toBe(0);
          }
        });
      }
    }

    // The page /staff/new is open: 1 create, and the "created" screen at the 2 widths.
    await fillNew(page, {
      name: LONG_NAME,
      email: LONG_EMAIL.replace('w', 'v'),
      role: 'prb_user',
      reason: REASON,
    });
    const created = await createdBy(page, () => submitNew(page));
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await reflow('created', width);
      expect(await shownAndCut(page, created.initialPassword)).toEqual({ shown: 1, cut: 0 });
    }
  } finally {
    await page.setViewportSize(V1280);
    await page.context().close();
  }
});
