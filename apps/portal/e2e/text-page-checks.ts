// The checks of a help or policy page in the browser (R1-104).
import { expect, type Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';

/** No content is lost at this width, and on a phone each link outside a sentence is 44 px high. */
export async function expectGoodLayout(page: Page, width: number, name: string): Promise<void> {
  expect(await page.evaluate(findReflowProblems, width), `${name}: reflow`).toEqual([]);
  if (width >= 768) return;
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main :is(a, summary), footer a')]
      .filter((element) => element.closest('p') === null)
      .filter((element) => element.getBoundingClientRect().height < 43.5)
      .map((element) => element.textContent),
  );
  expect(small, `${name}: targets below 44 px`).toEqual([]);
}
