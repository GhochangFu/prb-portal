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

/** The names of the "View event <id>" links of the list, in their order. */
export async function eventLinks(page: Page): Promise<string[]> {
  return (await page.getByRole('link', { name: /^View event \d+$/ }).allInnerTexts()).map((text) =>
    text.trim(),
  );
}

/** The search parameters of the URL of the page. */
export function urlParams(page: Page): URLSearchParams {
  return new URL(page.url()).searchParams;
}

/** The texts that no page of the audit log shows (no technical detail, design §16). */
export const TECHNICAL = ['bad_request', 'class-validator', '    at ', 'select ', 'internal_error'];
