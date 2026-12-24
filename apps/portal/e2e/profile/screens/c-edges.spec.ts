// The edges and the spaces that the screen check of the inner pages found (R1-97, TC-R1-97-77). The
// accounts, the drives and the files are synthetic.
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { setDisplayCookies } from '../../helpers';
import { withRows } from '../applications/applications-world';
import { expect, test } from '../drives/edit-world';
import { W, boxOf, draftD1 } from '../drives/layout-world';
import { CONF, PREVIEW, draftD4, submitByRequest } from '../drives/submit-world';
import { P1, T1 } from '../drives/upload-world';
import { emptyA2 } from '../layout-a/world-a';
import { ORIGIN } from '../world';

async function show(page: Page, path: string, width: number): Promise<void> {
  await setDisplayCookies(page.context(), { size: '100' }, ORIGIN);
  await page.setViewportSize({ width, height: 768 });
  await page.goto(path);
}

/** The box of the text itself (its lines), not of the element. */
function inkOf(item: Locator): Promise<{ left: number; right: number; top: number }> {
  return item.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node !== null && (node as Text).data.trim() === '') node = walker.nextNode();
    if (node === null) throw new Error('no text');
    const range = document.createRange();
    range.selectNodeContents(node);
    const { left, right, top } = range.getBoundingClientRect();
    return { left, right, top };
  });
}

test('TC-R1-97-77 (heads) the group heads of the preview are equal, and Edit ends at the edge', async ({
  page,
  drives,
  apply,
  upload,
}) => {
  test.setTimeout(120_000);
  await drives.setClock(T1);
  await draftD4(page, drives, apply, upload);
  for (const width of [320, 375, 1366]) {
    await show(page, PREVIEW, width);
    const heads = page.locator('.rb-preview-group > .rb-grouphead');
    await expect(heads).toHaveCount(5);
    const first = await boxOf(heads.first());
    const profile = await boxOf(heads.last());
    expect(Math.abs(first.height - profile.height), String(width)).toBeLessThan(1);
    const values = await boxOf(page.locator('.rb-preview-group > dl').first());
    const link = heads.first().getByRole('link');
    // The head and the list have the same side space of 12 px.
    expect(Math.abs((await inkOf(link)).right - (values.right - 12)), String(width)).toBeLessThan(
      2,
    );
    if (width < 768) expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
  }
  await submitByRequest(page);
  await show(page, CONF, 1366);
  const labels = page.locator('.rb-submitted-facts dt');
  await expect(labels).toHaveCount(2);
  expect(
    Math.abs((await inkOf(labels.first())).top - (await inkOf(labels.last())).top),
  ).toBeLessThan(1);
  for (const [path, width] of [
    [CONF, 375],
    [`/bn${CONF}`, 320],
  ] as const) {
    await show(page, path, width);
    const link = page.locator('.rb-submitted a.rb-btn');
    const icon = await boxOf(link.locator('svg'));
    expect((await inkOf(link)).left - icon.right, path).toBeLessThan(12);
  }
});

test('TC-R1-97-77 (choices) an error does not touch the boxes above it', async ({
  page,
  drives,
  apply,
}) => {
  await drives.setClock(T1);
  await draftD1(page, drives, apply);
  await show(page, `${W}?section=service`, 375);
  const error = page.locator('.rb-choices + .rb-error-msg').first();
  await expect(async () => {
    await page.getByRole('button', { name: t('en', 'apply.saveContinue'), exact: true }).click();
    await expect(error).toBeVisible({ timeout: 1000 });
  }).toPass();
  const boxes = await boxOf(page.locator('.rb-choices:has(+ .rb-error-msg)').first());
  expect((await boxOf(error)).top - boxes.bottom).toBeGreaterThanOrEqual(4);
});

test('TC-R1-97-77 (breadcrumb) on 2 lines the slash ends the first line and the lines are near', async ({
  page,
  drives,
}) => {
  await drives.setClock(T1);
  await drives.cand(page, P1);
  await show(page, W, 320);
  const items = page.locator('.rb-breadcrumb > li');
  await expect(items).toHaveCount(2);
  const first = await boxOf(items.first());
  const second = await boxOf(items.last());
  expect(second.top - first.bottom).toBeGreaterThanOrEqual(0);
  expect(second.top - first.bottom).toBeLessThan(1);
  expect(Math.abs((await inkOf(items.last())).left - first.left)).toBeLessThan(1);
});

test('TC-R1-97-77 (Aadhaar) the value is on the line of the other values of its row', async ({
  page,
  world,
  drives,
}) => {
  await drives.setClock(T1);
  await emptyA2(page, world);
  for (const width of [768, 1366]) {
    await show(page, '/profile', width);
    const rows = page.locator('#personal .rb-review-row');
    const last = rows.last();
    await expect(last.locator('dt')).toHaveText(t('en', 'profile.field.aadhaar'));
    const lineOf = async (row: Locator): Promise<number> =>
      (await inkOf(row.locator('dd'))).top - (await inkOf(row.locator('dt'))).top;
    expect(
      Math.abs((await lineOf(last)) - (await lineOf(rows.first()))),
      String(width),
    ).toBeLessThan(2);
    expect((await boxOf(last.getByRole('link'))).height).toBeGreaterThanOrEqual(24);
  }
});

test('TC-R1-97-77 (download) at 320 px the text of the download fits on 1 line', async ({
  page,
  drives,
  apps,
}) => {
  await drives.setClock(T1);
  await withRows(page, drives, apps, P1);
  await show(page, '/applications', 320);
  const link = page.locator('.rb-appcard a.rb-btn:has(svg)').first();
  await expect(link).toBeVisible();
  const lines = await link.evaluate((element) => {
    const text = Array.from(element.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
    const range = document.createRange();
    range.selectNodeContents(text ?? element);
    return new Set(Array.from(range.getClientRects(), (box) => Math.round(box.top))).size;
  });
  expect(lines).toBe(1);
  // In Bengali the text has 2 lines: there is space above and below, and the icon is beside it.
  await show(page, '/bn/applications', 320);
  const icon = await boxOf(link.locator('svg'));
  expect((await inkOf(link)).left - icon.right).toBeLessThan(12);
  expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
});
