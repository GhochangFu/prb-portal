// The warning before the end of the staff session in the console (R1-52 Task 11). TICK(n) moves
// the clock of M to T0+n s and the browser clock to the same time (page.clock is the clock of the
// browser context: each page of the context follows it). The browser clock stands still between 2
// ticks, so only TICK fires the timers of the page.
import { writeFile } from 'node:fs/promises';
import type { Page, Request, Response } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { TEXT } from '../../lib/messages';
import type { Control } from './control';
import { expect, test } from './fixtures';
import { transitionsDone, valueField } from './helpdesk-pages';
import { recordPageEvents } from './page-events';
import { navLinks, signInInBrowser } from './pages';
import { E2E_ORIGIN, T0 } from './ports';
import { SESSION, STAFF_COOKIE, type SeedName, type World } from './world';

const SECOND = 1_000;
const EXTEND = '/admin/v1/session/extend';
const ENDED_URL = `${E2E_ORIGIN}/sign-in?returnTo=%2Fdashboard&notice=session-ended`;
const TWO_MINUTES = 'your session ends in 2 minutes.';

function pathOf(req: Request): string {
  return new URL(req.url()).pathname;
}

function isSessionRead(req: Request): boolean {
  return req.method() === 'GET' && pathOf(req) === SESSION;
}

function statisticsPath(req: Request): boolean {
  return /^\/admin\/v1\/dashboard\/drives\/[^/]+\/statistics$/.test(pathOf(req));
}

function isExtend(req: Request): boolean {
  return req.method() === 'POST' && pathOf(req) === EXTEND;
}

/** The warning dialog of the page. */
function dialogOf(page: Page) {
  return page.getByRole('alertdialog', { name: TEXT.warningTitle });
}

/** The page with the dialog: the button "Stay signed in" and the button "Sign out". */
function stayButton(page: Page) {
  return dialogOf(page).getByRole('button', { name: TEXT.warningStay });
}

function signOutButton(page: Page) {
  return dialogOf(page).getByRole('button', { name: TEXT.warningSignOut });
}

/** The text of the dialog (the element of aria-describedby). */
async function dialogText(page: Page): Promise<string> {
  return dialogOf(page).evaluate((dialog) => {
    const id = dialog.getAttribute('aria-describedby') ?? '';
    return document.getElementById(id)?.textContent ?? '';
  });
}

/** TICK(n): the clock of M, then the browser clock, to T0 + n s. */
async function tick(page: Page, control: Control, n: number): Promise<void> {
  const target = T0 + n * SECOND;
  await control.clock(target);
  const now = await page.evaluate(() => Date.now());
  if (target > now) await page.clock.runFor(target - now);
}

/**
 * The Given of TC-R1-52-30: `name` signed in at T0 (on M), the browser clock stopped at T0, and the
 * page `path` loaded at T0. Waits for the first read of the end of the session.
 */
async function openAtT0(
  page: Page,
  world: World,
  control: Control,
  name: SeedName,
  path: string,
): Promise<void> {
  await control.clock(T0);
  await world.seed(name);
  await world.logIn(page, name);
  await page.clock.install({ time: T0 - 5 * SECOND });
  await page.clock.pauseAt(T0);
  await loadAndRead(page, path);
}

/** Opens `path` and waits for the first read of the end of the session (the timers are set). */
async function loadAndRead(page: Page, path: string): Promise<void> {
  const read = page.waitForResponse((res) => isSessionRead(res.request()));
  await page.goto(path);
  expect((await read).status()).toBe(200);
}

/** The answer of the next read of the end of the session. */
function nextRead(page: Page): Promise<Response> {
  return page.waitForResponse((res) => isSessionRead(res.request()));
}

// TC-R1-52-31 failed 2 times in CI: the dialog was gone 1 s before the end. The cause was a late
// close event of the Modal: it came after the dialog opened again, and the page sent a second
// extend (repaired in Modal.tsx of @prb/ui). A failed test writes the calls and the page loads next
// to its page snapshot, and CI keeps both files (TC-R1-01-100).
let events: string[] = [];

test.beforeEach(({ page }) => {
  events = recordPageEvents(page);
});

test.afterEach(async ({}, info) => {
  if (info.status === info.expectedStatus) return;
  await writeFile(info.outputPath('page-events.txt'), `${events.join('\n')}\n`);
});

test('TC-R1-52-30 the warning shows 2 minutes before the idle end, with the focus on "Stay signed in"', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'PA1', '/dashboard');

  await tick(page, control, 779);
  await expect(dialogOf(page)).toHaveCount(0);

  const read = nextRead(page);
  await tick(page, control, 780);
  await read;
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  const ids = await dialog.evaluate((element) => ({
    title: document.getElementById(element.getAttribute('aria-labelledby') ?? '')?.textContent,
    text: document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent,
  }));
  expect(ids.title).toBe(TEXT.warningTitle);
  expect(ids.text?.endsWith(TWO_MINUTES)).toBe(true);
  expect(await dialog.getByRole('button').allInnerTexts()).toEqual([
    TEXT.warningSignOut,
    TEXT.warningStay,
  ]);
  await expect(stayButton(page)).toBeFocused();

  // The page behind the dialog is inert: a control there cannot take the focus.
  const refresh = page.locator('main button', { hasText: 'Refresh' });
  await refresh.evaluate((button: HTMLElement) => {
    button.focus();
  });
  await expect(stayButton(page)).toBeFocused();
});

test('TC-R1-52-31 "Stay signed in" sends 1 extend, closes the dialog and moves the idle end', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await refresh.focus();
  const extends_: Request[] = [];
  page.on('request', (req) => {
    if (isExtend(req)) extends_.push(req);
  });

  const read = nextRead(page);
  await tick(page, control, 800);
  await read;
  await expect(dialogOf(page)).toBeVisible();
  const answer = page.waitForResponse((res) => isExtend(res.request()));
  await stayButton(page).click();
  expect((await answer).status()).toBe(200);
  await expect(dialogOf(page)).toHaveCount(0);
  await expect(refresh).toBeFocused();
  expect(extends_).toHaveLength(1);
  expect(extends_[0]?.headers()['x-prb-background']).toBeUndefined();

  await tick(page, control, 1579);
  await expect(dialogOf(page)).toHaveCount(0);
  const again = nextRead(page);
  await tick(page, control, 1580);
  await again;
  await expect(dialogOf(page)).toBeVisible();
  await tick(page, control, 1699);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/dashboard`);
  await expect(dialogOf(page)).toBeVisible();
  expect(extends_).toHaveLength(1);
  expect(await world.auditCount('staff.session_extended')).toBe(1);
});

test('TC-R1-52-32 the automatic refresh does not move the end and does not hide or reset the warning', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  const toM: Request[] = [];
  page.on('request', (req) => {
    if (pathOf(req).startsWith('/admin/v1/')) toM.push(req);
  });
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  const statistics = (): Request[] => toM.filter(statisticsPath);
  const loadReads = toM.length;
  expect(loadReads).toBe(1); // the first read of the warning

  // 1 automatic refresh each 60 s up to T0+780 (each with the background header).
  // The next refresh is set when the answer of the last one comes: each tick waits for it.
  const refreshed = (): Promise<Response> =>
    page.waitForResponse((res) => statisticsPath(res.request()));
  for (let s = 60; s <= 780; s += 60) {
    const answer = refreshed();
    await tick(page, control, s);
    expect((await answer).status(), `T0+${String(s)}`).toBe(200);
  }
  await expect(dialogOf(page)).toBeVisible();
  expect(await dialogText(page)).toContain('2 minutes');

  // Each text of the dialog from now on.
  await dialogOf(page).evaluate((dialog) => {
    const id = dialog.getAttribute('aria-describedby') ?? '';
    const texts: string[] = [];
    (window as unknown as { warningTexts: string[] }).warningTexts = texts;
    const text = document.getElementById(id);
    if (text === null) return;
    new MutationObserver(() => {
      texts.push(text.textContent);
    }).observe(text, { childList: true, characterData: true, subtree: true });
  });

  const answer = refreshed();
  await tick(page, control, 840);
  expect((await answer).status()).toBe(200);
  await expect(dialogOf(page)).toBeVisible();
  await expect.poll(() => dialogText(page)).toContain('in 1 minute.');
  await tick(page, control, 899);
  await expect(dialogOf(page)).toBeVisible();
  await expect.poll(() => dialogText(page)).toContain('in less than 1 minute.');
  const texts = await page.evaluate(
    () => (window as unknown as { warningTexts: string[] }).warningTexts,
  );
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) expect(text).not.toContain('2 minutes');

  // Each request of the page to M had the background header.
  expect(statistics().length).toBe(14);
  for (const req of toM) {
    expect(req.headers()['x-prb-background'], `${req.method()} ${pathOf(req)}`).toBe('1');
  }

  await tick(page, control, 900);
  await page.waitForURL(ENDED_URL);
});

test('TC-R1-52-33 at the idle end the console goes to the sign-in page with the ended notice', async ({
  page,
  context,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  await tick(page, control, 780);
  await expect(dialogOf(page)).toBeVisible();

  await tick(page, control, 900);
  await page.waitForURL(ENDED_URL);
  await expect(page.locator('main')).toContainText(TEXT.sessionEnded);
  expect((await context.cookies()).some((cookie) => cookie.name === STAFF_COOKIE)).toBe(false);

  // A new sign-in goes back to /dashboard.
  await signInInBrowser(page, world, 'PA1');
  await expect(page).toHaveURL(`${E2E_ORIGIN}/dashboard`);
});

test('TC-R1-52-34 "Sign out" in the dialog ends the session', async ({ page, world, control }) => {
  await world.seedST();
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  await tick(page, control, 780);
  await expect(dialogOf(page)).toBeVisible();

  await signOutButton(page).click();
  await page.waitForURL(`${E2E_ORIGIN}/sign-in?notice=signed-out`);
  await expect(page.getByText(TEXT.signedOut)).toBeVisible();
  expect(await world.auditCount('staff.logout')).toBe(1);
  expect(await world.auditCount('staff.session_extended')).toBe(0);
});

// PA1 (prb_admin) cannot open /helpdesk: SA1 opens the 2 pages (the plan says to tell the lead).
test('TC-R1-52-35 (a) a page load in another tab moves the warning', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'SA1', '/dashboard');
  const b = await page.context().newPage();
  await loadAndRead(b, '/helpdesk');

  await tick(page, control, 600);
  // In B, the link "Dashboard": a real request at T0+600.
  const bRead = nextRead(b);
  await navLinks(b).filter({ hasText: 'Dashboard' }).click();
  await b.waitForURL((url) => url.pathname === '/dashboard');
  await bRead;

  const aRead = nextRead(page);
  await tick(page, control, 780);
  await aRead;
  await expect(dialogOf(page)).toHaveCount(0);
  await expect(dialogOf(b)).toHaveCount(0);

  await tick(page, control, 900);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/dashboard`);
  await expect(dialogOf(page)).toHaveCount(0);

  const later = nextRead(page);
  await tick(page, control, 1380);
  await later;
  await expect(dialogOf(page)).toBeVisible();
  await b.close();
});

test('TC-R1-52-35 (b) "Stay signed in" in another tab closes the dialog at the old end', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'SA1', '/dashboard');
  const b = await page.context().newPage();
  await loadAndRead(b, '/helpdesk');

  await tick(page, control, 780);
  await expect(dialogOf(page)).toBeVisible();
  await expect(dialogOf(b)).toBeVisible();
  await tick(page, control, 790);
  const answer = page.waitForResponse((res) => isExtend(res.request()));
  await stayButton(page).click();
  expect((await answer).status()).toBe(200);
  await expect(dialogOf(page)).toHaveCount(0);

  const bRead = nextRead(b);
  await tick(page, control, 900);
  expect((await bRead).status()).toBe(200);
  await expect(dialogOf(b)).toHaveCount(0);
  await expect(b).toHaveURL(`${E2E_ORIGIN}/helpdesk`);
  expect((await b.request.get('/admin/v1/me')).status()).toBe(200);
  await b.close();
});

test('TC-R1-52-36 "Stay signed in" after the end goes to the sign-in page', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  await tick(page, control, 780);
  await expect(dialogOf(page)).toBeVisible();

  // A sleeping laptop: only the clock of M moves.
  await control.clock(T0 + 905 * SECOND);
  const answer = page.waitForResponse((res) => isExtend(res.request()));
  await stayButton(page).click();
  expect((await answer).status()).toBe(401);
  await page.waitForURL(ENDED_URL);
  expect(await world.auditCount('staff.session_extended')).toBe(0);
});

test('TC-R1-52-37 at the time limit the dialog has only "Sign out"', async ({
  page,
  world,
  control,
}) => {
  test.setTimeout(90_000);
  await world.seedST();
  await control.mStart({ STAFF_SESSION_ABSOLUTE_SECONDS: '3600' });
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  // A real page load each 600 s up to T0+3000.
  for (let s = 600; s <= 3000; s += 600) {
    await tick(page, control, s);
    await loadAndRead(page, '/dashboard');
  }

  const read = nextRead(page);
  await tick(page, control, 3480);
  await read;
  await expect(dialogOf(page)).toBeVisible();
  expect(await dialogText(page)).toBe(TEXT.warningAbsolute.replace('<time>', '2 minutes'));
  await expect(stayButton(page)).toHaveCount(0);
  await expect(signOutButton(page)).toBeVisible();
  await expect(signOutButton(page)).toBeFocused();

  // Escape does nothing at the time limit (planner decision P12).
  const extends_: Request[] = [];
  page.on('request', (req) => {
    if (isExtend(req)) extends_.push(req);
  });
  await page.keyboard.press('Escape');
  await expect(dialogOf(page)).toBeVisible();
  expect(extends_).toEqual([]);

  await tick(page, control, 3600);
  await page.waitForURL(
    (url) =>
      url.pathname === '/sign-in' &&
      url.search.startsWith('?returnTo=') &&
      url.search.endsWith('notice=session-ended'),
  );
});

/**
 * axe with the browser clock running: axe waits with setTimeout, and the stopped clock never fires
 * its timers. The dialog stays open: the end of the session is 120 s away.
 */
async function axeWithClock(page: Page): Promise<void> {
  await page.clock.resume();
  await transitionsDone(page);
  await expectNoAxeViolations(page);
}

/** The dialog text has no live region, no status and no timer around it. */
async function expectNotAnnounced(page: Page): Promise<void> {
  const announced = await dialogOf(page).evaluate((dialog) => {
    const text = document.getElementById(dialog.getAttribute('aria-describedby') ?? '');
    return text?.closest('[aria-live], [role="status"], [role="timer"]') !== null;
  });
  expect(announced).toBe(false);
}

test('TC-R1-52-38 the dialog passes axe, keeps the focus, and Escape extends', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await refresh.focus();
  await tick(page, control, 780);
  await expect(dialogOf(page)).toBeVisible();
  await axeWithClock(page);
  await expectNotAnnounced(page);

  const inDialog = (): Promise<string> =>
    page.evaluate(() => {
      const active = document.activeElement;
      return active?.closest('dialog[open]') === null ? 'outside' : (active?.textContent ?? '');
    });
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press('Tab');
    expect([TEXT.warningStay, TEXT.warningSignOut]).toContain(await inDialog());
  }
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press('Shift+Tab');
    expect([TEXT.warningStay, TEXT.warningSignOut]).toContain(await inDialog());
  }

  const extends_: Request[] = [];
  page.on('request', (req) => {
    if (isExtend(req)) extends_.push(req);
  });
  const answer = page.waitForResponse((res) => isExtend(res.request()));
  await page.keyboard.press('Escape');
  expect((await answer).status()).toBe(200);
  await expect(dialogOf(page)).toHaveCount(0);
  await expect(refresh).toBeFocused();
  expect(extends_).toHaveLength(1);
});

test('TC-R1-52-38 (Enter) Enter on "Stay signed in" extends and gives the focus back', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await openAtT0(page, world, control, 'PA1', '/dashboard');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await refresh.focus();
  await tick(page, control, 780);
  await expect(stayButton(page)).toBeFocused();
  const extends_: Request[] = [];
  page.on('request', (req) => {
    if (isExtend(req)) extends_.push(req);
  });
  const answer = page.waitForResponse((res) => isExtend(res.request()));
  await page.keyboard.press('Enter');
  expect((await answer).status()).toBe(200);
  await expect(dialogOf(page)).toHaveCount(0);
  await expect(refresh).toBeFocused();
  expect(extends_).toHaveLength(1);
});

// PA1 cannot open /helpdesk: PU1 (as TC-R1-52-39).
test('TC-R1-52-38 (helpdesk) the dialog passes axe on /helpdesk', async ({
  page,
  world,
  control,
}) => {
  await openAtT0(page, world, control, 'PU1', '/helpdesk');
  await tick(page, control, 780);
  await expect(dialogOf(page)).toBeVisible();
  await axeWithClock(page);
  await expectNotAnnounced(page);
});

test('TC-R1-52-39 "Stay signed in" keeps the work on the page', async ({
  page,
  world,
  control,
}) => {
  await openAtT0(page, world, control, 'PU1', '/helpdesk');
  await valueField(page).fill('9876500001');
  const documents: string[] = [];
  page.on('request', (req) => {
    if (req.isNavigationRequest()) documents.push(req.url());
  });

  await tick(page, control, 780);
  await expect(dialogOf(page)).toBeVisible();
  const answer = page.waitForResponse((res) => isExtend(res.request()));
  await stayButton(page).click();
  expect((await answer).status()).toBe(200);
  await expect(dialogOf(page)).toHaveCount(0);
  expect(documents).toEqual([]);
  await expect(valueField(page)).toHaveValue('9876500001');
});
