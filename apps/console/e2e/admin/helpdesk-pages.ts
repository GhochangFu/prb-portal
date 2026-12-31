// The page helpers of the helpdesk tests (R1-25): the opening of the search page from the side
// navigation (click again until the target opens: TC-R1-58-43), the fields of the search form, a
// search, and the rows of the result table. Task 11: the sign-in helpers of the helpdesk specs (a
// page of a new browser context, a request context with a session, the form token of the page)
// and the link to the detail page, the end of the colour transitions before axe.
import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type Locator,
  type Page,
  type PlaywrightWorkerArgs,
} from '@playwright/test';
import { SEARCH_ROUTE } from './helpdesk-world';
import { navLinks, signInInBrowser } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import { STAFF_COOKIE, type SeedName, type World } from './world';

export const HELPDESK_LINK = 'Helpdesk search';
export const NO_ACCESS = 'You do not have access to this page';
export const LEAD =
  'Find a candidate and see the state of each application. You cannot change data here. We write each search to the audit log.';
export const KIND_LABEL = 'Search by';
export const VALUE_LABEL = 'Search text';
export const DOB_LABEL = 'Date of birth (only for a name search)';

/** The kinds of the select "Search by" by their words. */
export type KindWord =
  | 'Application number'
  | 'Registration number'
  | 'Mobile number'
  | 'E-mail address'
  | 'Name and date of birth';

/** The link "Helpdesk search" of the side navigation. */
export function helpdeskLink(page: Page): Locator {
  return navLinks(page).filter({ hasText: HELPDESK_LINK });
}

/** Selects "Helpdesk search" in the side navigation until the URL is /helpdesk. */
export async function openFromNavigation(page: Page): Promise<void> {
  const link = helpdeskLink(page);
  await expect(async () => {
    await link.click();
    await expect(page).toHaveURL((url) => url.pathname === '/helpdesk' && url.search === '', {
      timeout: 1000,
    });
  }).toPass();
}

/** The fields of the search form (the label of a required field has an aria-hidden mark). */
export function kindField(page: Page): Locator {
  return page.getByRole('combobox', { name: KIND_LABEL, exact: true });
}

export function valueField(page: Page): Locator {
  return page.getByRole('textbox', { name: VALUE_LABEL, exact: true });
}

export function dobField(page: Page): Locator {
  return page.getByLabel(DOB_LABEL, { exact: true });
}

export function searchButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Search', exact: true });
}

/** The heading "Results" (it takes the focus after each answer). */
export function resultsHeading(page: Page): Locator {
  return page.getByRole('heading', { level: 2, name: 'Results', exact: true });
}

/** Fills the form (the date only when given). */
export async function fillSearch(
  page: Page,
  kind: KindWord,
  value: string,
  dateOfBirth?: string,
): Promise<void> {
  await kindField(page).selectOption({ label: kind });
  await valueField(page).fill(value);
  if (dateOfBirth !== undefined) await dobField(page).fill(dateOfBirth);
}

/** Fills the form and selects "Search"; then waits for the focus on "Results". */
export async function search(
  page: Page,
  kind: KindWord,
  value: string,
  dateOfBirth?: string,
): Promise<void> {
  await fillSearch(page, kind, value, dateOfBirth);
  await searchButton(page).click();
  await expect(resultsHeading(page)).toBeFocused();
}

/** The result table (its caption is the count). */
export function resultTable(page: Page): Locator {
  return page.getByRole('main').locator('table');
}

/** The cell texts of each body row of the result table, in their order. */
export async function resultRows(page: Page): Promise<string[][]> {
  const rows: string[][] = [];
  for (const row of await resultTable(page).locator('tbody tr').all()) {
    rows.push(
      (await row.locator('th, td').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()),
    );
  }
  return rows;
}

export const NO_REDIRECT = { maxRedirects: 0 };

// The account of the test-case file, seeded when this test did not seed it yet.
async function seeded(world: World, name: SeedName): Promise<void> {
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
}

/** A page in a new browser context of the console origin, signed in as `name`. */
export async function signedIn(browser: Browser, world: World, name: SeedName): Promise<Page> {
  await seeded(world, name);
  const context = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const page = await context.newPage();
  await signInInBrowser(page, world, name);
  return page;
}

/** A request context of the console origin with the session of `name`. */
export async function session(
  world: World,
  playwright: PlaywrightWorkerArgs['playwright'],
  name: SeedName,
): Promise<APIRequestContext> {
  await seeded(world, name);
  const context = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  await world.logIn({ request: context }, name);
  return context;
}

/** The session cookie of a request context. */
export async function cookieOf(context: APIRequestContext): Promise<string> {
  const cookie = (await context.storageState()).cookies.find((item) => item.name === STAFF_COOKIE);
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie.value;
}

/** The form token of the search page of the session (the hidden field of the form). */
export async function pageToken(context: APIRequestContext): Promise<string> {
  const res = await context.get('/helpdesk', NO_REDIRECT);
  expect(res.status(), 'GET /helpdesk').toBe(200);
  const found = /name="token" value="([^"]+)"/.exec(await res.text());
  if (found?.[1] === undefined) throw new Error('no form token on the page');
  return found[1];
}

/** POST /helpdesk/search with the JSON data and the Origin of the console; no redirect follow. */
export function searchOf(
  context: APIRequestContext,
  data: unknown,
  headers: Record<string, string> = {},
): Promise<APIResponse> {
  return context.post(SEARCH_ROUTE, {
    data,
    headers: { origin: E2E_ORIGIN, ...headers },
    ...NO_REDIRECT,
  });
}

/** The link "View <registration number>" of the result table. */
export function viewLink(page: Page, registrationNo: string): Locator {
  return page.getByRole('link', { name: `View ${registrationNo}`, exact: true });
}

/** Selects the link of the row until the URL is the detail page (click again: TC-R1-58-43). */
export async function openDetail(page: Page, registrationNo: string, id: string): Promise<void> {
  const link = viewLink(page, registrationNo);
  await expect(async () => {
    await link.click();
    await expect(page).toHaveURL(`${E2E_ORIGIN}/helpdesk/candidates/${id}`, { timeout: 1000 });
  }).toPass();
}

/** Waits until the colour transitions (0.15 s on the buttons after a load) end: axe reads the end colours. */
export async function transitionsDone(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}
