// The close event of the Modal in a real browser (R1-101). The browser sends the event of
// dialog.close() in a later task, so the dialog can be open again when the event comes. The fixture
// `modal?host=keep` counts the onClose calls of the host and keeps the dialog open.
import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers.js';

const REOPENS = 3;

/** An event of the dialog. A close is `late` when the dialog is open again at that time. */
type DialogEvent = 'cancel' | 'close' | 'late close';

/** Opens the dialog. The result reads the events that the browser sent to it. */
async function openDialog(page: Page): Promise<() => Promise<DialogEvent[]>> {
  await open(page, 'modal', { params: { host: 'keep' } });
  const dialog = page.locator('dialog');
  // The capture phase: before the Modal gets the event and shows the dialog again.
  const events = await dialog.evaluateHandle((element) => {
    const list: DialogEvent[] = [];
    element.addEventListener('cancel', () => list.push('cancel'), true);
    element.addEventListener(
      'close',
      () => list.push((element as HTMLDialogElement).open ? 'late close' : 'close'),
      true,
    );
    return list;
  });
  await page.getByRole('button', { name: 'Show session warning' }).click();
  await expect(dialog).toBeVisible();
  return () => events.evaluate((list) => [...list]);
}

async function expectCalls(page: Page, calls: number): Promise<void> {
  await expect(page.getByText('Calls of onClose:')).toHaveText(
    `Calls of onClose: ${String(calls)}`,
  );
}

/**
 * Presses Escape 2 times. At the first press Chromium asks with a `cancel` event. At the second
 * press it sends a `cancel` event that nobody can stop, and closes the dialog itself. The host gets
 * a call for each of these 3 events, and the Modal shows the dialog again. No read of the page
 * comes between the presses: Playwright marks a read as an action of the user, and then Chromium
 * asks again and does not close the dialog.
 */
async function pressEscapeTwice(
  page: Page,
  events: () => Promise<DialogEvent[]>,
  before: DialogEvent[],
): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(events).toEqual([...before, 'cancel', 'cancel', 'close']);
  await expectCalls(page, 3);
  await expect(page.locator('dialog')).toBeVisible();
}

test('TC-R1-101-01 a close and an open in 1 task give the host no onClose call', async ({
  page,
}) => {
  const events = await openDialog(page);
  for (let i = 1; i <= REOPENS; i += 1) {
    await page.getByRole('button', { name: 'Close and open again' }).click();
    // The proof that the test makes the race: the dialog is open again when the event comes.
    await expect.poll(events).toEqual(Array.from({ length: i }, () => 'late close'));
  }
  await expectCalls(page, 0);
  await expect(page.locator('dialog')).toBeVisible();
});

test('TC-R1-101-02 each of 2 Escape presses reaches the host', async ({ page }) => {
  const events = await openDialog(page);
  await pressEscapeTwice(page, events, []);
});

test('TC-R1-101-03 after a close and an open in 1 task, each of 2 Escape presses reaches the host', async ({
  page,
}) => {
  const events = await openDialog(page);
  await page.getByRole('button', { name: 'Close and open again' }).click();
  await expect.poll(events).toEqual(['late close']);
  await pressEscapeTwice(page, events, ['late close']);
});
