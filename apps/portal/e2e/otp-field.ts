// The checks of the OTP field in the browser (R1-151): the 6 digits show as marks until the
// candidate selects "Show OTP".
import { expect, type Locator } from '@playwright/test';

/** The "Show OTP" button of the field of these 6 boxes. */
export function showButton(boxes: Locator): Locator {
  return boxes
    .first()
    .locator('xpath=ancestor::fieldset[1]')
    .getByRole('button', { name: 'Show OTP', exact: true });
}

/** The way each box draws its text: `disc` hides the digit, `none` shows it. */
function drawnAs(boxes: Locator): Promise<string[]> {
  return boxes.evaluateAll((all) =>
    all.map((box) => getComputedStyle(box).getPropertyValue('-webkit-text-security')),
  );
}

export async function expectHidden(boxes: Locator, label: string): Promise<void> {
  await expect(boxes, label).toHaveCount(6);
  await expect(showButton(boxes), label).toHaveAttribute('aria-pressed', 'false');
  expect(await drawnAs(boxes), label).toEqual(Array(6).fill('disc'));
}

export async function expectShown(boxes: Locator, label: string): Promise<void> {
  await expect(showButton(boxes), label).toHaveAttribute('aria-pressed', 'true');
  expect(await drawnAs(boxes), label).toEqual(Array(6).fill('none'));
}
