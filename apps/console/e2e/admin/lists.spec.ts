// R1-161, pull request 2: the look of the list pages and of the dashboard in the browser: the first
// screen, the widths, the box of a table, and the filters on a desktop, on a phone and with no
// JavaScript.
import type { Page } from '@playwright/test';
import { V390 } from '../helpers';
import { auditWorld } from './audit-world';
import { contactWorld, createRequest, ACCOUNTS, E1, field, N1, press } from './contact-world';
import { draftStaffPage, draftWorld, R, S1 } from './draft-world';
import { duplicateWorld } from './duplicate-world';
import { expect, test } from './fixtures';
import { resultsHeading, search, signedIn } from './helpdesk-pages';
import { helpdeskWorld, HW } from './helpdesk-world';
import { HOLD_DRIVE, holdWorld } from './hold-world';
import { checkList } from './list-check';
import { masterWorld } from './master-world';
import { APPLICATION_NO, ENDED, LIVE, MAIL, messageWorld } from './message-world';
import { E2E_ORIGIN, UA } from './ports';

const box = (page: Page) => page.locator('main .rb-console-table').first();
const DESKTOP = { width: 1440, height: 900 };

test('TC-R1-161-24 and -25 the drives, the drafts and the seat matrix', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  const drafts = draftWorld(world);
  await drafts.reset();
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    await drafts.startDraft(page, R, 'kpc_new_26');
    await drafts.startDraft(page, S1, 'kpsi_new_26');
    for (const [name, path] of [
      ['drives', '/drives'],
      ['drafts', '/drives/config-drafts'],
      ['seat-matrix', '/seat-matrix'],
    ] as const) {
      await page.goto(path);
      await checkList(page, name);
    }
  } finally {
    await page.context().close();
    await drafts.reset();
  }
});

test('TC-R1-161-24 and -25 the duplicates and the held applications', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(180_000);
  const dup = duplicateWorld(world, playwright);
  const holds = holdWorld(world, dup);
  await dup.reset();
  await holds.reset();
  try {
    await dup.fq();
    await holds.seedHold({ heldName: 'অনন্যা মণ্ডল', validName: 'ANANYA MONDAL' });
    const page = await signedIn(browser, world, 'SA1');
    await page.goto('/duplicates');
    await checkList(page, 'duplicates');
    await page.goto(`/holds?drive=${HOLD_DRIVE}`);
    await checkList(page, 'holds');
    await page.context().close();
  } finally {
    await holds.reset();
    await dup.reset();
  }
});

test('TC-R1-161-24 and -25 the helpdesk search', async ({ browser, world }) => {
  test.setTimeout(120_000);
  const hd = helpdeskWorld(world);
  await hd.reset();
  try {
    await hd.hw();
    const page = await signedIn(browser, world, 'SA1');
    await page.goto('/helpdesk');
    await search(page, 'Mobile number', HW.H1.mobile);
    await checkList(page, 'helpdesk');
    await page.context().close();
  } finally {
    await hd.reset();
  }
});

test('TC-R1-161-24 and -25 the contact changes and their requests', async ({ browser, world }) => {
  test.setTimeout(180_000);
  const contact = contactWorld(world);
  await contact.reset();
  try {
    const ids = await contact.accounts();
    const page = await signedIn(browser, world, 'SA1');
    await page.goto('/contact-changes');
    await page.getByLabel('Search by').selectOption({ label: 'Mobile number' });
    await field(page, 'Search text').fill(ACCOUNTS.A1.mobile);
    await press(page, 'Search');
    await expect(resultsHeading(page)).toBeFocused();
    await checkList(page, 'contact-changes');
    const admin = await signedIn(browser, world, 'PA1');
    await createRequest(admin.context().request, {
      candidateId: ids.A2,
      lost: 'both',
      newMobile: N1,
      newEmail: E1,
    });
    await admin.context().close();
    await page.goto('/contact-changes/requests');
    await checkList(page, 'contact-requests');
    await page.context().close();
  } finally {
    await contact.reset();
  }
});

test('TC-R1-161-24 and -25 the messages', async ({ browser, world }) => {
  test.setTimeout(120_000);
  const messages = messageWorld(world);
  await messages.reset();
  try {
    await messages.candidate();
    await messages.save(LIVE, ENDED, MAIL);
    const page = await signedIn(browser, world, 'SA1');
    await page.goto('/messages');
    await search(page, 'Application number', APPLICATION_NO);
    await checkList(page, 'messages');
    await page.context().close();
  } finally {
    await messages.reset();
  }
});

test('TC-R1-161-24 and -25 the staff, the audit log, the master data and the dashboard', async ({
  browser,
  world,
}) => {
  test.setTimeout(240_000);
  const masters = masterWorld();
  const audit = auditWorld(world);
  await masters.reset();
  await audit.reset();
  try {
    await masters.p127();
    await world.seedST();
    for (const name of ['SA3', 'PA1', 'PA2', 'PU1'] as const) await world.seed(name);
    const page = await signedIn(browser, world, 'SA1');
    await audit.seedAE();
    for (const [name, path] of [
      ['staff', '/staff'],
      ['audit-log', '/audit-log'],
      ['master-list', '/master-data/police-stations'],
      ['dashboard', '/dashboard?drive=kpsi26'],
    ] as const) {
      await page.goto(path);
      await checkList(page, name);
    }
    await page.context().close();
  } finally {
    await audit.reset();
    await masters.reset();
  }
});

test('TC-R1-161-17 and -18 the heading of a table stays, and on a phone the rows are cards', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const masters = masterWorld();
  await masters.reset();
  try {
    await masters.p127();
    const page = await signedIn(browser, world, 'SA1');
    await page.setViewportSize(DESKTOP);
    await page.goto('/master-data/police-stations');
    const table = box(page);
    const head = table.getByRole('columnheader', { name: 'Code' });
    await table.focus();
    await expect(table).toBeFocused();
    await table.evaluate((element) => {
      element.scrollTop = 400;
    });
    expect(await table.evaluate((element) => element.scrollTop)).toBe(400);
    const [top, headTop] = [(await table.boundingBox())?.y ?? 0, (await head.boundingBox())?.y];
    expect(Math.abs((headTop ?? 0) - top)).toBeLessThan(4);
    // With large text at 1024 px the table is wider than the box: the actions stay at the right side.
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-text-size', '120');
    });
    const spare = await table.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(spare).toBeGreaterThan(20);
    const act = table.locator('tbody tr .rb-console-act').first();
    for (const left of [0, spare]) {
      await table.evaluate((element, to) => {
        element.scrollLeft = to;
      }, left);
      const [frame, cell] = [await table.boundingBox(), await act.boundingBox()];
      const right = (b: typeof frame) => (b?.x ?? 0) + (b?.width ?? 0);
      expect(Math.abs(right(frame) - right(cell))).toBeLessThan(3);
    }
    await page.evaluate(() => {
      document.documentElement.removeAttribute('data-text-size');
    });
    await page.setViewportSize(DESKTOP);
    // The whole box fits under the fixed header.
    const height = (await table.boundingBox())?.height ?? 0;
    expect(height).toBeLessThan(DESKTOP.height - 100);

    await page.setViewportSize(V390);
    // The heading stays only for a screen reader.
    expect((await table.locator('thead').boundingBox())?.width).toBe(1);
    const size = await table.evaluate((element) => [element.scrollHeight, element.clientHeight]);
    expect(size[0]).toBe(size[1]);
    const first = table.locator('tbody tr').first();
    expect(await first.evaluate((row) => getComputedStyle(row).display)).toBe('block');
    // The button of a row is easy to touch.
    const button = await first.getByRole('link').boundingBox();
    expect(button?.height).toBeGreaterThanOrEqual(44);
    await page.context().close();
  } finally {
    await masters.reset();
  }
});

test('TC-R1-161-21 and -22 the filters show on a desktop and are behind a button on a phone', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.setViewportSize(DESKTOP);
    await page.goto('/audit-log?action=staff.login');
    const button = page.locator('main summary');
    const fields = page.locator('main form').locator('input, select');
    await expect(fields).toHaveCount(9);
    await expect(button).toBeHidden();
    const tops = await fields.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top));
    expect(new Set(tops.map(Math.round)).size).toBe(2);

    await page.setViewportSize(V390);
    await page.reload();
    await expect(button).toHaveText('Filters 1 in use');
    await expect(fields.first()).toBeHidden();
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(fields.first()).toBeVisible();
    await expect(page.getByLabel('Action', { exact: true })).toHaveValue('staff.login');

    // The error of a field is never behind the button.
    await page.goto('/audit-log?fromIst=x&toIst=y');
    await expect(page.locator('.rb-errsum')).toBeVisible();
    await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
    await expect(fields.first()).toBeVisible();
  } finally {
    await page.context().close();
  }
});

test('TC-R1-161-22 on a phone the link of a filter error goes to its field', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.setViewportSize(V390);
    for (const [path, id] of [
      ['/duplicates?status=x', 'status'],
      ['/staff?role=x', 'role'],
      ['/audit-log?limit=x', 'db'],
      ['/audit-log?actorRole=x', 'actorRole'],
      ['/master-data/police-stations?active=x', 'q'],
    ] as const) {
      await page.goto(path);
      await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
      await page.locator('.rb-errsum a').first().click({ timeout: 5000 });
      await expect(page.locator(`main #${id}`), path).toBeFocused();
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-161-29 the fields and the buttons of the filters are not cut at 1024 px', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.setViewportSize({ width: 1024, height: 768 });
    const problems: string[] = [];
    const paths = ['/audit-log', '/helpdesk', '/contact-changes', '/duplicates', '/staff'];
    for (const [path, menu] of paths.flatMap((p) => [
      [p, 'small'] as const,
      [p, 'full'] as const,
    ])) {
      await page.context().addCookies([{ name: 'prb_console_menu', value: menu, url: E2E_ORIGIN }]);
      await page.goto(path);
      await expect(page.locator('.rb-root.rb-console')).toHaveAttribute('data-menu', menu);
      for (const size of ['100', '120']) {
        const found = await page.evaluate((textSize) => {
          document.documentElement.setAttribute('data-text-size', textSize);
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const form = document.querySelector('main .rb-console-filters');
          if (form === null) return ['no filters'];
          const list: string[] = [];
          for (const field of form.querySelectorAll<HTMLElement>('.rb-input, .rb-select')) {
            // The date, the time and the button of the calendar need more space than a word.
            const least = field.getAttribute('type') === 'datetime-local' ? 12.5 : 8.5;
            const width = field.getBoundingClientRect().width / rem;
            if (width < least) list.push(`${field.id}: ${width.toFixed(1)}rem`);
          }
          const tops = Array.from(form.querySelectorAll('.rb-actions > *'), (button) =>
            Math.round(button.getBoundingClientRect().top),
          );
          if (Math.max(...tops) - Math.min(...tops) > 12) list.push('the buttons are in 2 rows');
          // The buttons are beside a field, or just below the last field.
          const box = (selector: string): DOMRect[] =>
            Array.from(form.querySelectorAll(selector), (e) => e.getBoundingClientRect());
          const ends = box('.rb-input, .rb-select').map((rect) => rect.bottom);
          const space = (Math.min(...tops) - Math.max(...ends)) / rem;
          if (space > 1) list.push(`${space.toFixed(1)}rem of empty space above the buttons`);
          return list;
        }, size);
        problems.push(...found.map((text) => `${path} ${menu} ${size} %: ${text}`));
      }
    }
    expect(problems).toEqual([]);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-161-30 the calendar button is light on a dark field', async ({ browser, world }) => {
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.goto('/audit-log');
    for (const [theme, scheme] of [
      ['contrast', 'dark'],
      ['dark', 'dark'],
    ] as const) {
      await page.evaluate((name) => {
        document.documentElement.setAttribute('data-theme', name);
      }, theme);
      await expect(page.locator('#fromIst'), theme).toHaveCSS('color-scheme', scheme);
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-161-23 the filters work with no JavaScript', async ({ browser, world }) => {
  test.setTimeout(90_000);
  // 1 login for the 2 screens: a one-time code is good for 1 login only.
  const signed = await signedIn(browser, world, 'SA1');
  const cookies = await signed.context().cookies();
  await signed.context().close();
  for (const viewport of [DESKTOP, V390]) {
    const context = await browser.newContext({
      baseURL: E2E_ORIGIN,
      userAgent: UA,
      javaScriptEnabled: false,
      viewport,
    });
    try {
      await context.addCookies(cookies);
      const page = await context.newPage();
      await page.goto('/staff');
      const role = page.getByRole('combobox', { name: 'Role' });
      await expect(role).toBeVisible();
      await role.selectOption({ label: 'PRB admin' });
      await page.getByRole('button', { name: 'Apply the filters' }).click();
      await expect(page).toHaveURL(/role=prb_admin/);
      await expect(role.locator('option:checked')).toHaveText('PRB admin');
      await expect(page.getByText('No account has this role and state.')).toBeVisible();
    } finally {
      await context.close();
    }
  }
});
