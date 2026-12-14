// The shared values and helpers of the layout-A tests of the application form (R1-59): the drafts
// D0 to D3 of the test-case file, the fills of step 2, the locators of the frame and the reads of
// boxes and texts. The test data is synthetic.
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import type { AccountInput } from '../world';
import { type Apply, P1, SVC_H, expect } from './apply-world';
import type { CandValues, Drives } from './drives-world';

export const W = '/drives/wbp_cons_2024/apply';
export const NAME = 'WBP Constable / Lady Constable 2024';
export const NAME_BN = 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪';
export const SAVED = 'Draft saved at 12:00 pm';
export const AFTER_CLOSE = '2024-04-06T06:30:00.000Z';
/** The body of the section `education` (the values of SECTIONS of upload-world.ts). */
export const EDUCATION = {
  class_x_year: 2011,
  hs_passed: true,
  hs_year: 2013,
  graduation_year: 2016,
};

/** D0 then the start: a new account, logged in, POST of the draft (201). The page is not opened. */
export async function started(
  page: Page,
  drives: Drives,
  apply: Apply,
  who: CandValues = P1,
): Promise<AccountInput> {
  const input = await drives.cand(page, who);
  expect((await apply.draft(page)).status()).toBe(201);
  return input;
}

/** D1: started + `personal` saved (version 2). */
export async function draftD1(
  page: Page,
  drives: Drives,
  apply: Apply,
  who: CandValues = P1,
): Promise<AccountInput> {
  const input = await started(page, drives, apply, who);
  expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
  return input;
}

/** D2: D1 + `service` saved with SVC_H(3, 0, 0) (version 3). */
export async function draftD2(
  page: Page,
  drives: Drives,
  apply: Apply,
  who: CandValues = P1,
): Promise<AccountInput> {
  const input = await draftD1(page, drives, apply, who);
  expect((await apply.save(page, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
  return input;
}

/** D3: D2 + `education` saved with EDUCATION (version 4). */
export async function draftD3(
  page: Page,
  drives: Drives,
  apply: Apply,
  who: CandValues = P1,
): Promise<AccountInput> {
  const input = await draftD2(page, drives, apply, who);
  expect((await apply.save(page, 'education', 3, EDUCATION)).status()).toBe(200);
  return input;
}

function main(page: Page): Locator {
  return page.getByRole('main');
}

function group(page: Page, name: string): Locator {
  return main(page).getByRole('group', { name, exact: true });
}

/** Step 2 as TC-R1-59-31: Home Guard, 3, 0, 0, nco No, msp No. */
export async function fillService(page: Page): Promise<void> {
  await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
  await main(page).getByRole('textbox', { name: 'Service: years', exact: true }).fill('3');
  await main(page).getByRole('textbox', { name: 'Service: months', exact: true }).fill('0');
  await main(page).getByRole('textbox', { name: 'Service: days', exact: true }).fill('0');
  await group(page, 'Non-commissioned officer').getByRole('radio', { name: 'No' }).check();
  await group(page, 'Military service').getByRole('radio', { name: 'No' }).check();
}

/** HG8: Home Guard and Military service Yes (8 fields show). */
export async function fillHG8(page: Page): Promise<void> {
  await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
  await group(page, 'Military service').getByRole('radio', { name: 'Yes' }).check();
  await expect(group(page, 'Military service to')).toBeVisible();
}

/** The nav named 'Application steps' (bn: the bn value of frame.stepsLabel). */
export function stepper(page: Page, lang: 'en' | 'bn' = 'en'): Locator {
  return page.getByRole('navigation', { name: t(lang, 'frame.stepsLabel'), exact: true });
}

/** The step card in main. */
export function stepCard(page: Page): Locator {
  return page.locator('main .rb-stepcard');
}

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

/** The box of the element (getBoundingClientRect). */
export async function boxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      width: r.width,
      height: r.height,
    };
  });
}

/** The number of visible elements in `main` whose own text (text nodes only, trimmed) is `text`. */
export async function visibleCount(page: Page, text: string): Promise<number> {
  await expect(main(page)).toBeVisible();
  return main(page).evaluate((root, wanted) => {
    let count = 0;
    for (const element of Array.from(root.querySelectorAll('*'))) {
      const own = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .trim();
      if (own !== wanted) continue;
      const html = element as HTMLElement;
      const style = getComputedStyle(html);
      const box = html.getBoundingClientRect();
      if (style.visibility === 'hidden' || box.width === 0 || box.height === 0) continue;
      count += 1;
    }
    return count;
  }, text);
}

/** The texts of the elements of the selector in `main` that are cut. */
export async function cutTexts(page: Page, selector: string): Promise<string[]> {
  await expect(main(page)).toBeVisible();
  return main(page).evaluate((root, sel) => {
    const cut: string[] = [];
    for (const element of Array.from(root.querySelectorAll<HTMLElement>(sel))) {
      if (element.getClientRects().length === 0) continue;
      if (
        element.scrollWidth > element.clientWidth + 1 ||
        element.scrollHeight > element.clientHeight + 1
      ) {
        cut.push(element.textContent.trim());
      }
    }
    return cut;
  }, selector);
}

/** The new rows of an audit action after `before`. */
export async function newEvents(apply: Apply, action: string, before: number): Promise<number> {
  return (await apply.driveEvents(action)).length - before;
}
