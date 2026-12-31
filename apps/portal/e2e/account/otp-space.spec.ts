// TC-R1-152-60: the button "Verify" of the OTP step has a space above and below it, on each page that
// uses the OTP panel: the sign-up, the password reset and the contact change. Invented candidates.
import type { Page } from '@playwright/test';
import { axeViolations, V1280, V390 } from '../helpers';
import { A1, ORIGIN } from '../profile/world';
import { fillBirthDate, fillSignUpDetails, otpBoxes } from './flows';
import { expect, N1, test } from './support';

function mainButton(page: Page, name: string) {
  return page.getByRole('main').getByRole('button', { name, exact: true });
}

/** The space in px from the button "Verify" to the nearest text above and below it in the page. */
async function spaceAround(page: Page): Promise<{ above: number; below: number }> {
  await expect(otpBoxes(page)).toHaveCount(6);
  await expect(mainButton(page, 'Verify')).toBeVisible();
  return mainButton(page, 'Verify').evaluate((button) => {
    const box = button.getBoundingClientRect();
    let above = Infinity;
    let below = Infinity;
    const main = button.closest('main');
    if (main === null) throw new Error('no main');
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      const parent = node.parentElement;
      if (node.textContent?.trim() === '' || parent === null) continue;
      if (button.contains(node) || parent.closest('.rb-sr, [hidden]') !== null) continue;
      // The line box of the text: the box of the block that holds it.
      let block = parent;
      while (getComputedStyle(block).display === 'inline' && block.parentElement !== null) {
        block = block.parentElement;
      }
      if (block.contains(button)) continue;
      const rect = block.getBoundingClientRect();
      // Only a text in the column of the button.
      if (rect.width === 0 || rect.right <= box.left || rect.left >= box.right) continue;
      // By the middle of the line: a text that is on the button has a space below 0.
      const middle = (rect.top + rect.bottom) / 2;
      if (middle < (box.top + box.bottom) / 2) above = Math.min(above, box.top - rect.bottom);
      else below = Math.min(below, rect.top - box.bottom);
    }
    return { above, below };
  });
}

for (const viewport of [V390, V1280]) {
  test(`TC-R1-152-60 the space around "Verify" (${String(viewport.width)} px)`, async ({
    page,
    world,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    const check = async (name: string): Promise<void> => {
      const { above, below } = await spaceAround(page);
      expect.soft(above, `${name} above`).toBeGreaterThanOrEqual(16);
      expect.soft(below, `${name} below`).toBeGreaterThanOrEqual(16);
      expect.soft(await axeViolations(page), name).toEqual([]);
    };

    await fillSignUpDetails(page, N1);
    await mainButton(page, 'Send OTP').click();
    await check('sign-up');

    await world.seedAccount(A1);
    await page.goto('/reset-password');
    await page.locator('#login').fill(A1.mobile);
    await fillBirthDate(page, A1.dateOfBirth);
    await mainButton(page, 'Send OTP').click();
    await check('reset');

    await world.logIn(page, A1);
    await page.goto(`${ORIGIN}/account/change-mobile`);
    await page.locator('#new-value').fill(N1.mobile);
    await mainButton(page, 'Continue').click();
    await mainButton(page, 'Send OTP').click();
    await check('contact change');
  });
}

/** The space in px from the button "Change these details" to the nearest part above and below it. */
async function spaceOfChange(page: Page): Promise<{ above: number; below: number }> {
  const button = mainButton(page, 'Change these details');
  await expect(button).toBeVisible();
  return button.evaluate((element) => {
    const box = element.getBoundingClientRect();
    let above = Infinity;
    let below = Infinity;
    const parts = element
      .closest('main')
      ?.querySelectorAll('p, label, legend, h2, h3, input, button');
    for (const part of parts ?? []) {
      if (part === element || part.closest('.rb-sr, [hidden]') !== null) continue;
      const rect = part.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.right <= box.left || rect.left >= box.right) continue;
      if (rect.bottom <= box.top + 1) above = Math.min(above, box.top - rect.bottom);
      else if (rect.top >= box.bottom - 1) below = Math.min(below, rect.top - box.bottom);
    }
    return { above, below };
  });
}

for (const viewport of [V390, V1280]) {
  test(`TC-R1-153-89 the space around "Change these details" (${String(viewport.width)} px)`, async ({
    page,
    world,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    const check = async (name: string): Promise<void> => {
      await expect(otpBoxes(page)).toHaveCount(6);
      const { above, below } = await spaceOfChange(page);
      expect.soft(above, `${name} above`).toBeGreaterThanOrEqual(16);
      expect.soft(below, `${name} below`).toBeGreaterThanOrEqual(16);
    };
    await fillSignUpDetails(page, N1);
    await mainButton(page, 'Send OTP').click();
    await check('sign-up');
    await world.seedAccount(A1);
    await page.goto('/reset-password');
    await page.locator('#login').fill(A1.mobile);
    await fillBirthDate(page, A1.dateOfBirth);
    await mainButton(page, 'Send OTP').click();
    await check('reset');
    // The contact change: the button before the OTP panel, by its place.
    await world.logIn(page, A1);
    await page.goto(`${ORIGIN}/account/change-mobile`);
    await page.locator('#new-value').fill(N1.mobile);
    await mainButton(page, 'Continue').click();
    await mainButton(page, 'Send OTP').click();
    await expect(otpBoxes(page)).toHaveCount(6);
    const legend = await page.getByRole('main').locator('legend').boundingBox();
    const above = await page
      .getByRole('main')
      .locator('legend')
      .evaluate((element) => {
        const top = element.getBoundingClientRect().top;
        const parts = [...(element.closest('main')?.querySelectorAll('p, input, button') ?? [])];
        return Math.min(
          ...parts
            .map((part) => part.getBoundingClientRect())
            .filter((rect) => rect.height > 0 && rect.bottom <= top + 1)
            .map((rect) => top - rect.bottom),
        );
      });
    expect(legend).not.toBeNull();
    expect.soft(above, 'contact change').toBeGreaterThanOrEqual(16);
  });
}
