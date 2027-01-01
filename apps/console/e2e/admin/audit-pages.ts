// The page helpers of the audit log tests (R1-28): the fields of the filter form, the links of the
// list and the texts of the error states.
import type { Locator, Page } from '@playwright/test';

export const NO_ACCESS = 'You do not have access to this page';
export const BAD_FILTER = 'The filter is not valid. Check the values and try again.';
export const CANNOT_SHOW = 'The audit log cannot be shown now. Try again later.';
export const UUID = /Request ID: [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
// A range of 4 hours on 8 Dec 2026 (IST), as the URL has it.
export const FROM_1130 = '2026-12-08T11:30:00.000+05:30';
export const TO_1530 = '2026-12-08T15:30:00.000+05:30';

/** The field of the filter form with the label. */
export function field(page: Page, label: string): Locator {
  return page.getByLabel(label, { exact: true });
}

/** The "View event <id>" links of the list (to wait for them with toHaveText([...])). */
export function eventLinkItems(page: Page): Locator {
  return page.getByRole('link', { name: /^View event \d+$/ });
}

/** The names of the "View event <id>" links of the list, in their order. */
export async function eventLinks(page: Page): Promise<string[]> {
  return (await eventLinkItems(page).allInnerTexts()).map((text) =>
    text.replace(/\s+/g, ' ').trim(),
  );
}

/** The table of the old and new values of the detail page (the region that the h2 names). */
export function valuesTable(page: Page): Locator {
  return page
    .locator('main')
    .getByRole('region', { name: 'Old and new values', exact: true })
    .locator('table');
}

/** The search parameters of the URL of the page. */
export function urlParams(page: Page): URLSearchParams {
  return new URL(page.url()).searchParams;
}

/** The texts that no page of the audit log shows (no technical detail, design §16). */
export const TECHNICAL = ['bad_request', 'class-validator', '    at ', 'select ', 'internal_error'];

/** The rows of audit_chain_check of TC-R1-28-58 (T0 − 110 min and T0 − 50 min). */
export const CHECKS_58 = [
  {
    databaseName: 'prb_central',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T08:10:00.000Z',
    status: 'ok',
    checkedRows: 500,
    lastSeq: 500,
  },
  {
    databaseName: 'prb_central',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'ok',
    checkedRows: 510,
    lastSeq: 510,
  },
  {
    databaseName: 'prb_drive_kpsi26',
    tableName: 'audit_change',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'broken',
    reason: 'prev_hash_mismatch',
    firstBrokenSeq: 42,
  },
  {
    databaseName: 'prb_drive_wbpc26',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'unavailable',
  },
] as const;

/** The terms and the values of the dl of the detail page, in their order. */
export async function detailTerms(page: Page): Promise<Map<string, string>> {
  const terms = new Map<string, string>();
  const list = page.locator('main dl').first();
  for (const row of await list.locator('dt').all()) {
    const term = (await row.innerText()).trim();
    const value = (await row.locator('xpath=following-sibling::dd[1]').innerText()).trim();
    terms.set(term, value);
  }
  return terms;
}
