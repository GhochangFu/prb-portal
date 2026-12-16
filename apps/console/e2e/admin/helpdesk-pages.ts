// The page helpers of the helpdesk tests (R1-25): the opening of the search page from the side
// navigation (click again until the target opens: TC-R1-58-43), the fields of the search form, a
// search, and the rows of the result table.
import { expect, type Locator, type Page } from '@playwright/test';
import { navLinks } from './pages';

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
    rows.push((await row.locator('th, td').allInnerTexts()).map((text) => text.trim()));
  }
  return rows;
}
