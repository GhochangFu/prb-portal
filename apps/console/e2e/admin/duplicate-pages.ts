// The page helpers of the duplicate queue tests (R1-26): the links of the list, the opening of a
// pair page (click again until the target opens: TC-R1-58-43), the rows of the list table, the
// fields of the forms and the texts that no page shows.
import { expect, type Locator, type Page } from '@playwright/test';

/** The link "View the pair of <reg 1> and <reg 2>" of the list. */
export function pairLink(page: Page, reg1: string, reg2: string): Locator {
  return page.getByRole('link', { name: `View the pair of ${reg1} and ${reg2}`, exact: true });
}

/**
 * Clicks the link until the URL is /duplicates/<id>: after a page load a click can come before
 * the hydration (TC-R1-58-43).
 */
export async function openPair(page: Page, link: Locator, id: string): Promise<void> {
  const target = new RegExp(`/duplicates/${id}$`);
  await expect(async () => {
    if (!new URL(page.url()).pathname.startsWith('/duplicates/')) await link.click();
    await expect(page).toHaveURL(target, { timeout: 1000 });
  }).toPass();
}

/** The cell texts of each body row of the table "Duplicate pairs", in their order. */
export async function queueRows(page: Page): Promise<string[][]> {
  const table = page.getByRole('table', { name: 'Duplicate pairs', exact: true });
  const rows: string[][] = [];
  for (const row of await table.locator('tbody tr').all()) {
    rows.push((await row.locator('th, td').allInnerTexts()).map((text) => text.trim()));
  }
  return rows;
}

/**
 * The field of a form with the label. The label text of a required field ends with the mark "*"
 * (aria-hidden, not in the accessible name), so the label is matched with or without it.
 */
export function field(page: Page, label: string): Locator {
  const text = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.getByLabel(new RegExp(`^${text}\\*?$`));
}

/** The texts that no page of the duplicate queue shows (no technical detail, design §16). */
export const TECHNICAL: readonly string[] = [
  'bad_request',
  'internal_error',
  'duplicate_not_found',
  '    at ',
  'select ',
  'ECONNREFUSED',
];
