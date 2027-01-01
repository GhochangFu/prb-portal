// R1-161, pull request 3: the look of the detail pages, the forms and the version page in the
// browser: each part is in a card, no sideways scroll, the list of the parts, the fields side by
// side, and the dangerous actions. With R1_161_LISTS=<directory> the checks also save pictures.
import { PDF } from '@prb/files/test-support';
import type { Page } from '@playwright/test';
import { PDF_TEXT } from '../../lib/official-pdf-view';
import { V390 } from '../helpers';
import { auditWorld } from './audit-world';
import { contactWorld, createRequest, E1, N1 } from './contact-world';
import { makeDrafts, makeSendDrafts } from './draft-pages';
import { draftStaffPage, draftWorld, S1 } from './draft-world';
import { duplicateWorld } from './duplicate-world';
import { expect, test } from './fixtures';
import { signedIn } from './helpdesk-pages';
import { helpdeskWorld } from './helpdesk-world';
import { HOLD_DRIVE, holdWorld } from './hold-world';
import { checkWidths, settle } from './list-check';
import { masterWorld } from './master-world';
import { E2E_ORIGIN, UA } from './ports';
import { actionPath, staffPath } from './staff-pages';

const DESKTOP = { width: 1440, height: 900 };
const CODE = 'kp_cons_2024';

/** Each heading, form and table of the page is in a card. */
function outsideCards(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cards = '.rb-console-detail, .rb-console-table, .rb-panel, .rb-notice, .rb-errsum';
    const found: string[] = [];
    for (const part of document.querySelectorAll('main :is(h2, form, .rb-table-wrap)')) {
      if (part.closest(cards) === null && part.querySelector(cards) === null) {
        found.push(`${part.tagName.toLowerCase()} ${part.textContent.trim().slice(0, 40)}`);
      }
    }
    for (const box of document.querySelectorAll('main .rb-table-wrap:not(.rb-console-table)')) {
      found.push(`old table ${box.getAttribute('aria-label') ?? ''}`);
    }
    return found;
  });
}

/** A box, and the form or the box next to it, with less than 12 px between them. */
function touching(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const boxes = '.rb-console-detail, .rb-console-table, .rb-panel, .rb-notice, .rb-console-strip';
    const found: string[] = [];
    for (const box of document.querySelectorAll<HTMLElement>(`main :is(${boxes}, form)`)) {
      const next = box.nextElementSibling;
      if (!(next instanceof HTMLElement) || next.offsetHeight === 0) continue;
      if (!box.matches(boxes) && !next.matches(boxes)) continue;
      const gap = next.getBoundingClientRect().top - box.getBoundingClientRect().bottom;
      if (gap > -1 && gap < 11.5) {
        found.push(
          `${String(Math.round(gap))}px: ${box.className} - ${next.textContent.slice(0, 30)}`,
        );
      }
    }
    return found;
  });
}

/** The links to an action that do not look like a button. A link back to a list may be plain. */
function plainActions(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLAnchorElement>('main :is(p, li) > a'))
      .filter(
        (link) =>
          link.textContent === link.parentElement?.textContent &&
          !link.classList.contains('rb-btn') &&
          link.closest('.rb-notice, .rb-errsum, nav, table') === null &&
          link.hash === '' &&
          !/^(Back to |All versions |New search|Go (back )?to )/.test(link.textContent),
      )
      .map((link) => link.textContent),
  );
}

/** The cells of the body that stay at the top of the scroll box: only the heading may stay. */
function stickyRows(page: Page): Promise<number> {
  return page
    .locator('main tbody th')
    .evaluateAll((all) => all.filter((e) => getComputedStyle(e).position === 'sticky').length);
}

async function checkDetails(page: Page, name: string, path: string): Promise<void> {
  await page.setViewportSize(DESKTOP);
  const answer = await page.goto(path);
  expect(answer?.status(), path).toBe(200);
  await settle(page);
  expect.soft(await outsideCards(page), `${name}: not in a card`).toEqual([]);
  expect.soft(await touching(page), `${name}: too near`).toEqual([]);
  expect.soft(await plainActions(page), `${name}: not a button`).toEqual([]);
  expect.soft(await stickyRows(page), `${name}: sticky rows`).toBe(0);
  await checkWidths(page, name);
}

test('TC-R1-161-37 the pages of a drive, of a version and of its publish', async ({
  browser,
  world,
}) => {
  test.setTimeout(300_000);
  await world.drivesWorld();
  await world.recordEdited(S1.code, 2, 'SM2');
  await world.drivePrepare(S1.code, 2, 'SA1');
  await world.drivePrepare(CODE, 2, 'SA1');
  await world.driveApprove(CODE, 2, 'SA3');
  await world.drivePublish(CODE, 2, 'SA1');
  const page = await signedIn(browser, world, 'SA2');
  try {
    for (const [name, path] of [
      ['drive', `/drives/${CODE}`],
      ['version', `/drives/${CODE}/versions/2`],
      ['version-decide', `/drives/${S1.code}/versions/2`],
      ['compare', `/drives/${CODE}/compare?from=1&to=2`],
      ['recheck', `/drives/${CODE}/versions/2/recheck`],
      ['official-pdf', `/drives/${CODE}/official-pdf`],
    ] as const) {
      await checkDetails(page, name, path);
    }
    // A PDF that waits for the approval of another super admin, then the public PDF.
    const uploader = await signedIn(browser, world, 'SA1');
    await uploader.goto(`/drives/${CODE}/official-pdf`);
    await uploader
      .getByLabel(PDF_TEXT.fileLabel)
      .setInputFiles({
        name: 'a.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(PDF(2_000)),
      });
    await uploader.getByRole('button', { name: PDF_TEXT.upload, exact: true }).click();
    await uploader.waitForURL('**/official-pdf?notice=uploaded');
    await uploader.context().close();
    await checkDetails(page, 'official-pdf-waiting', `/drives/${CODE}/official-pdf`);
    await page.getByRole('button', { name: PDF_TEXT.approve, exact: true }).click();
    await page.waitForURL('**/official-pdf?notice=approved');
    await checkDetails(page, 'official-pdf-public', `/drives/${CODE}/official-pdf`);
    // The link of a version is on 1 line, also with large text.
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(`/drives/${CODE}`);
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-text-size', '120');
    });
    const link = page.getByRole('link', { name: 'View version 1', exact: true });
    expect(await link.evaluate((e) => e.getClientRects().length)).toBe(1);
    await world.driveApprove(S1.code, 2, 'SA3');
    await checkDetails(page, 'version-approved', `/drives/${S1.code}/versions/2`);
    await checkDetails(page, 'publish', `/drives/${S1.code}/versions/2/publish`);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-161-37 the pages of a configuration draft', async ({ browser, world }) => {
  test.setTimeout(420_000);
  const drafts = draftWorld(world);
  await drafts.reset();
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const { good } = await makeDrafts(page, drafts);
    const { matrix, results, send } = await makeSendDrafts(page, drafts);
    for (const [name, path] of [
      ['draft', `${good}?check=1`],
      ['draft-seats', `${good}/seat-matrix`],
      ['draft-seats-errors', `${matrix}/seat-matrix?check=1`],
      ['draft-other-parts', `${good}/other-parts`],
      ['draft-results', `${results}/results`],
      ['draft-send', `${send}/send`],
      ['draft-discard', `${good}/discard`],
      ['draft-new', `/drives/config-drafts/new?drive=${S1.code}&version=2`],
    ] as const) {
      await checkDetails(page, name, path);
    }
    // The 2 dates are side by side, and the forms of the parts are as wide as the other cards.
    await page.setViewportSize(DESKTOP);
    await page.goto(good);
    await settle(page);
    const box = (selector: string): Promise<{ y: number; width: number }> =>
      page.locator(selector).evaluate((e) => {
        const { y, width } = e.getBoundingClientRect();
        return { y: Math.round(y), width: Math.round(width) };
      });
    expect((await box('#dates-opensAt')).y).toBe((await box('#dates-closesAt')).y);
    expect((await box('.draft-part:has(#dates)')).width).toBe(
      (await box('main > .rb-console-detail:has(#check)')).width,
    );
  } finally {
    await page.context().close();
    await drafts.reset();
  }
});

test('TC-R1-161-37 the page of 1 pair and of 1 held application', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(180_000);
  const dup = duplicateWorld(world, playwright);
  const holds = holdWorld(world, dup);
  await dup.reset();
  await holds.reset();
  try {
    const { q } = await dup.fq();
    const hold = await holds.seedHold({ heldName: 'অনন্যা মণ্ডল', validName: 'ANANYA MONDAL' });
    const page = await signedIn(browser, world, 'SA1');
    await checkDetails(page, 'pair', `/duplicates/${q.Q1}`);
    await page.goto(`/duplicates/${q.Q1}`);
    await expect(page.locator('.rb-console-danger .rb-btn-danger')).toHaveText(/^Refuse/);
    await checkDetails(page, 'hold', `/holds/${HOLD_DRIVE}/${hold}`);
    // The held and the valid application are side by side.
    const tops = await page
      .locator('#held, #valid')
      .evaluateAll((all) => all.map((card) => Math.round(card.getBoundingClientRect().top)));
    expect(tops).toHaveLength(2);
    expect(tops[0]).toBe(tops[1]);
    await page.context().close();
  } finally {
    await holds.reset();
    await dup.reset();
  }
});

test('TC-R1-161-37 the pages of 1 candidate and of 1 contact change', async ({
  browser,
  world,
}) => {
  test.setTimeout(240_000);
  const contact = contactWorld(world);
  const helpdesk = helpdeskWorld(world);
  const masters = masterWorld();
  await contact.reset();
  try {
    const ids = await contact.accounts();
    const admin = await signedIn(browser, world, 'PA1');
    const request = await createRequest(admin.context().request, {
      candidateId: ids.A2,
      lost: 'both',
      newMobile: N1,
      newEmail: E1,
    });
    await admin.context().close();
    const page = await signedIn(browser, world, 'SA1');
    const candidate = `/contact-changes/candidates/${ids.A2}`;
    await checkDetails(page, 'contact-candidate', candidate);
    await checkDetails(page, 'contact-lock', `${candidate}/lock`);
    await checkDetails(page, 'contact-request', `/contact-changes/requests/${request}`);
    await contact.reset();
    await masters.m0();
    const ids2 = await helpdesk.hw();
    await helpdesk.profiles(ids2);
    await helpdesk.address(ids2.H1);
    await checkDetails(page, 'helpdesk-candidate', `/helpdesk/candidates/${ids2.H1}`);
    // The name of a group in a group is above its list, so its values have room.
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const values = page.locator('.helpdesk-profile dd dd dd:not(:has(dl))');
      await expect(values.filter({ hasText: 'West Bengal' }).first()).toBeVisible();
      const widths = await values.evaluateAll((all) =>
        all.map((value) => Math.round(value.getBoundingClientRect().width)),
      );
      expect(Math.min(...widths), `${String(width)} px`).toBeGreaterThanOrEqual(140);
    }
    await page.context().close();
  } finally {
    await masters.reset();
    await contact.reset();
  }
});

test('TC-R1-161-37 the pages of 1 staff account, 1 audit event and 1 row of the master data', async ({
  browser,
  world,
}) => {
  test.setTimeout(300_000);
  const masters = masterWorld();
  const audit = auditWorld(world);
  await masters.reset();
  await audit.reset();
  try {
    await masters.p127();
    await world.seedST();
    for (const name of ['SA1', 'SA2', 'PU1'] as const) await world.seed(name);
    const page = await signedIn(browser, world, 'SA1');
    await audit.seedAE();
    const { id } = world.seeded('PU1');
    for (const [name, path] of [
      ['staff-account', staffPath(id)],
      ['staff-disable', actionPath(id, 'disable')],
      ['staff-grant', `${actionPath(id, 'grant')}?code=verification.work`],
      ['staff-new', '/staff/new'],
      ['audit-event', '/audit-log/event?db=central&id=103'],
      ['master-row', '/master-data/states/IN-WB'],
      ['master-active', '/master-data/states/IN-WB/active'],
      ['master-new', '/master-data/police-stations/new'],
      ['password', '/account/password'],
    ] as const) {
      await checkDetails(page, name, path);
    }
    await page.context().close();
  } finally {
    await audit.reset();
    await masters.reset();
  }
});

test('TC-R1-161-38 each link of the list goes to its part, and the header does not cover it', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  await world.drivesWorld();
  await world.recordEdited(S1.code, 2, 'SM2');
  const signed = await signedIn(browser, world, 'SA1');
  const cookies = await signed.context().cookies();
  await signed.context().close();
  // Also with no JavaScript: the links are plain links.
  for (const [width, height, size, javaScriptEnabled] of [
    [1440, 900, '100', true],
    [1440, 900, '100', false],
    [1024, 768, '120', true],
    [768, 1024, '120', true],
    [390, 844, '100', true],
    [320, 640, '120', true],
  ] as const) {
    const at = `${String(width)} px, ${size} %, script ${String(javaScriptEnabled)}`;
    const context = await browser.newContext({
      baseURL: E2E_ORIGIN,
      userAgent: UA,
      viewport: { width, height },
      reducedMotion: 'reduce',
      javaScriptEnabled,
    });
    try {
      await context.addCookies([
        ...cookies,
        { name: 'prb_text_size', value: size, url: E2E_ORIGIN },
      ]);
      const page = await context.newPage();
      await page.goto(`/drives/${S1.code}/versions/2`);
      const list = page.getByRole('navigation', { name: 'Parts of this page' });
      const links = list.getByRole('link');
      // Each card of the page is in the list.
      const cards = page.locator('main section.rb-console-detail[id]');
      expect(await links.count(), at).toBe(await cards.count());
      expect(await links.count(), at).toBeGreaterThanOrEqual(5);
      // No link is outside the screen: the list does not slide.
      const last = await links.evaluateAll((all) =>
        Math.max(...all.map((link) => Math.round(link.getBoundingClientRect().right))),
      );
      expect(last, at).toBeLessThanOrEqual(width);
      for (const link of await links.all()) {
        const id = ((await link.getAttribute('href')) ?? '').slice(1);
        await link.focus();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL((url) => url.hash === `#${id}`);
        const heading = page.locator(`#${id}-heading`);
        await expect(heading, at).toBeInViewport({ ratio: 1 });
        const covered = await heading.evaluate((element) => {
          const { left, top, width: w, height: h } = element.getBoundingClientRect();
          const hit = document.elementFromPoint(left + Math.min(w, 20) / 2, top + h / 2);
          return !(hit === element || element.contains(hit));
        });
        expect(covered, `${at}: ${id}`).toBe(false);
      }
      // On a wide screen the list stays at the right side; the last part does not move it away.
      if (width >= 768) {
        await expect(list, at).toBeInViewport({ ratio: 1 });
        const box = await list.boundingBox();
        const card = await cards.last().boundingBox();
        if (width === 1440) {
          expect((box?.x ?? 0) + 1).toBeGreaterThan((card?.x ?? 0) + (card?.width ?? 0));
        }
      }
    } finally {
      await context.close();
    }
  }
});

test('TC-R1-161-39 the short fields are side by side on a desktop and 1 below the other on a phone', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const page = await signedIn(browser, world, 'SA1');
  const top = async (id: string): Promise<number> =>
    Math.round((await page.locator(`[id="${id}"]`).boundingBox())?.y ?? -1);
  const height = async (id: string): Promise<number> =>
    (await page.locator(`[id="${id}"]`).boundingBox())?.height ?? 0;
  try {
    for (const [path, first, second] of [
      ['/staff/new', 'staff-name', 'staff-email'],
      ['/master-data/police-stations/new', 'add-nameEn', 'add-nameBn'],
    ] as const) {
      await page.setViewportSize(DESKTOP);
      await page.goto(path);
      await settle(page);
      await expect(page.locator(`[id="${first}"]`)).toBeVisible();
      expect(await top(first), path).toBe(await top(second));
      expect(Math.round(await height(first)), path).toBe(36);
      await page.setViewportSize(V390);
      expect(await top(first), path).toBeLessThan(await top(second));
      expect(await height(first), path).toBeGreaterThanOrEqual(44);
    }
    // The reason is not too near to the names above it.
    const bottom = (await top('add-nameBn')) + (await height('add-nameBn'));
    const label = (await page.locator('label[for="add-reason"]').boundingBox())?.y ?? 0;
    expect(label - bottom).toBeGreaterThanOrEqual(12);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-161-40 a dangerous action has a red button in a card with a red edge', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'SA2');
  try {
    for (const path of [
      `/drives/${CODE}/versions/2`,
      // The same page after the approval: now it has the withdraw.
      `/drives/${CODE}/versions/2?approved`,
      actionPath(world.seeded('PU1').id, 'disable'),
      `/contact-changes/candidates/${ids.A1}/lock`,
    ]) {
      if (path.endsWith('?approved')) await world.driveApprove(CODE, 2, 'SA3');
      await page.goto(path);
      const button = page.locator('main .rb-btn-danger');
      await expect(button, path).toHaveCount(1);
      const card = page.locator('.rb-console-danger', { has: page.locator('.rb-btn-danger') });
      await expect(card, path).toBeVisible();
      await expect(card.locator('textarea'), path).toBeVisible();
      // A form with a script turns its button on after the start: this waits for the red.
      const red = await card.evaluate((e) => getComputedStyle(e).borderLeftColor);
      await expect(button, path).toHaveCSS('background-color', red);
      // A button that is off, or whose form is sent, is not red.
      const off = await button.evaluate((e) => {
        // The colour changes at once, not in a transition.
        e.style.transition = 'none';
        e.setAttribute('aria-disabled', 'true');
        const { backgroundColor } = getComputedStyle(e);
        e.removeAttribute('aria-disabled');
        return backgroundColor;
      });
      expect(off, path).not.toBe(red);
      // On a phone it has the width of its form, as each other button.
      await page.setViewportSize(V390);
      const width = (selector: string): Promise<number> =>
        card.locator(selector).evaluate((e) => Math.round(e.getBoundingClientRect().width));
      expect(await width('.rb-btn-danger'), path).toBe(await width('textarea'));
      await page.setViewportSize(DESKTOP);
    }
  } finally {
    await page.context().close();
    await contact.reset();
  }
});
