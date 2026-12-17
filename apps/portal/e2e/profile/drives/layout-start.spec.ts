// The start page in layout A (R1-59, revamp §6.5): the breadcrumb, the drive name as the h1 with the
// application strip, 1 start card with the eligibility table and "Start application"; after the
// start the page goes to step 1 (W3). Double press, 2 tabs, a failed start, a candidate who cannot
// apply, a profile that is not complete, and another candidate.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page, Request } from '@playwright/test';
import { V1280, V390 } from '../../helpers';
import { ORIGIN } from '../world';
import { P1, P2, SVC_H, T1, expect, test } from './apply-world';
import {
  EDUCATION,
  NAME,
  NAME_BN,
  W,
  boxOf,
  cutTexts,
  draftD2,
  newEvents,
  stepper,
} from './layout-world';

/** The 4 pairs of the strip of the start page (R1-67: the category of the drive for P1). */
const STRIP4: [string, string][] = [
  ['Advt. no.', 'CONLADYCON24'],
  ['Category', 'General'],
  ['Fee', '₹170'],
  ['Last date', '5 April 2024, 11:59 pm'],
];
const START = 'Start application';
const POST_URL = '**/candidate/v1/drives/wbp_cons_2024/application';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function h2(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

function startCard(page: Page): Locator {
  return main(page).locator('section.rb-compact');
}

async function stripPairs(page: Page): Promise<[string, string][]> {
  return main(page)
    .locator('dl.rb-strip > div')
    .evaluateAll((pairs) =>
      pairs.map((pair): [string, string] => [
        (pair.querySelector('dt')?.textContent ?? '').trim(),
        (pair.querySelector('.rb-strip-value')?.textContent ?? '').trim(),
      ]),
    );
}

// The POST requests of the draft that leave the page.
function posts(page: Page): Request[] {
  const list: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/application')) list.push(request);
  });
  return list;
}

test.describe('the start page in layout A', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-59-01 start page in layout A at 1280 px', async ({ page, drives, apply }) => {
    await drives.cand(page, P1);
    const list = (await (await page.request.get('/candidate/v1/drives')).json()) as {
      drives: { driveCode: string; eligibility: { rules: unknown[] } }[];
    };
    const item = list.drives.find((drive) => drive.driveCode === 'wbp_cons_2024');
    const ruleCount = item?.eligibility.rules.length ?? -1;
    expect(ruleCount).toBeGreaterThan(0);
    await page.goto(W);

    const breadcrumb = main(page).getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumb.getByRole('link', { name: 'Advertisements' })).toHaveAttribute(
      'href',
      '/drives',
    );
    await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(NAME);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText([NAME]);
    expect(await stripPairs(page)).toEqual(STRIP4);
    const pairs = main(page).locator('dl.rb-strip > div');
    await expect(pairs.nth(3)).toHaveClass(/\brb-strip-warning\b/);
    await expect(main(page).locator('dl.rb-strip > div.rb-strip-warning')).toHaveCount(1);

    const card = startCard(page);
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('heading', { level: 2 })).toHaveText(['Start your application']);
    await expect(card).toContainText(t('en', 'apply.start.lead'));
    await expect(card.locator('table thead th')).toHaveText(['Rule', 'Result']);
    await expect(card.locator('table tbody tr')).toHaveCount(ruleCount);
    await expect(card.getByRole('button', { name: START })).toBeVisible();
    // The DOM order: the breadcrumb, the h1, the strip, the card.
    const order = await main(page).evaluate((root) => {
      const marks = [
        root.querySelector('nav[aria-label="Breadcrumb"]'),
        root.querySelector('h1'),
        root.querySelector('dl.rb-strip'),
        root.querySelector('section.rb-compact'),
      ];
      return marks.every(
        (mark, index) =>
          mark !== null &&
          (index === 0 ||
            ((marks[index - 1] as Element).compareDocumentPosition(mark) &
              Node.DOCUMENT_POSITION_FOLLOWING) !==
              0),
      );
    });
    expect(order).toBe(true);
    // The strip is on the line of the h1.
    const title = await boxOf(main(page).locator('h1'));
    const strip = await boxOf(main(page).locator('dl.rb-strip'));
    expect(strip.top).toBeLessThan(title.bottom);
    expect(strip.left).toBeGreaterThanOrEqual(title.right - 0.5);
    // 2 columns at 1280 px: the badge is right of the rule text.
    const rows = card.locator('table tbody tr');
    for (let index = 0; index < ruleCount; index += 1) {
      const rule = await boxOf(rows.nth(index).locator('th'));
      const badge = await boxOf(rows.nth(index).locator('.rb-badge'));
      expect(badge.left, String(index)).toBeGreaterThanOrEqual(rule.right - 0.5);
    }
    // TC-R1-59-44 (start card): the compact scope inside the portal.
    expect(await card.evaluate((element) => element.closest('.rb-portal') !== null)).toBe(true);
    await expect(card).toHaveClass(/\brb-compact\b/);

    await expect(main(page).locator('form')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Application steps' })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: 'Save and continue' })).toHaveCount(0);
    expect((await apply.draftCounts()).drafts).toBe(0);
  });

  test('TC-R1-59-02 start page on a phone and in Bengali', async ({ page, drives }) => {
    await page.setViewportSize(V390);
    await drives.cand(page, P1);
    for (const lang of ['bn', 'en'] as const) {
      await page.goto(lang === 'bn' ? `/bn${W}` : W);
      const name = lang === 'bn' ? NAME_BN : NAME;
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText([name]);
      if (lang === 'bn') {
        await expect(main(page).locator('dl.rb-strip dt')).toHaveText([
          t('bn', 'frame.advtNo'),
          t('bn', 'frame.category'),
          t('bn', 'frame.fee'),
          t('bn', 'strip.lastDate'),
        ]);
        await expect(main(page).locator('dl.rb-strip .rb-id')).toHaveText('CONLADYCON24');
      }
      const button = main(page).getByRole('button', { name: t(lang, 'apply.start.button') });
      await expect(button).toBeVisible();
      const title = await boxOf(main(page).locator('h1'));
      const strip = await boxOf(main(page).locator('dl.rb-strip'));
      expect(strip.top, lang).toBeGreaterThanOrEqual(title.bottom - 0.5);
      expect(await page.evaluate(findReflowProblems, 390), lang).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), lang).toBe(390);
      const size = await boxOf(button);
      expect(size.width, lang).toBeGreaterThanOrEqual(44);
      expect(size.height, lang).toBeGreaterThanOrEqual(44);
      expect(await cutTexts(page, '.rb-strip-value'), lang).toEqual([]);
    }
  });

  test('TC-R1-59-03 W3: after the 201 the page goes to step 1', async ({ page, drives, apply }) => {
    for (const lang of ['en', 'bn'] as const) {
      const prefix = lang === 'bn' ? '/bn' : '';
      const before = (await apply.driveEvents('application.draft_started')).length;
      const draftsBefore = (await apply.draftCounts()).drafts;
      await drives.cand(page, P1);
      await page.goto(`${prefix}${W}`);
      const button = main(page).getByRole('button', { name: t(lang, 'apply.start.button') });
      await expect(button).toBeEnabled();
      const answer = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' && response.url().endsWith('/application'),
      );
      await button.click();
      expect((await answer).status(), lang).toBe(201);
      await expect(page).toHaveURL(`${ORIGIN}${prefix}${W}?section=personal`);
      const title = lang === 'bn' ? 'ব্যক্তিগত তথ্য' : 'Personal details';
      await expect(h2(page, title)).toBeVisible();
      await expect(h2(page, title)).toBeFocused();
      const one = stepper(page, lang).locator('ol > li').first();
      await expect(one).toHaveAttribute('aria-current', 'step');
      await expect(one.locator('.rb-hstep-state')).toHaveText(t(lang, 'frame.inProgress'));
      await expect(button).toHaveCount(0);
      expect((await apply.draftCounts()).drafts - draftsBefore, lang).toBe(1);
      expect(await newEvents(apply, 'application.draft_started', before), lang).toBe(1);
    }
  });

  test('TC-R1-59-04 double press of "Start application"', async ({ page, drives, apply }) => {
    await drives.cand(page, P1);
    const before = (await apply.driveEvents('application.draft_started')).length;
    await page.goto(W);
    const sent = posts(page);
    const button = main(page).getByRole('button', { name: START });
    await expect(button).toBeEnabled();
    await button.dblclick({ delay: 25 });
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=personal`);
    await expect(h2(page, 'Personal details')).toBeVisible();
    expect(sent).toHaveLength(1);
    expect((await apply.draftCounts()).drafts).toBe(1);
    expect(await newEvents(apply, 'application.draft_started', before)).toBe(1);
  });

  test('TC-R1-59-05 2 starts at the same time in 2 tabs', async ({ page, drives, apply }) => {
    await drives.cand(page, P1);
    const before = (await apply.driveEvents('application.draft_started')).length;
    const tabB = await page.context().newPage();
    await tabB.setViewportSize(V1280);
    for (const tab of [page, tabB]) {
      await tab.goto(W);
      await expect(main(tab).getByRole('button', { name: START })).toBeEnabled();
    }
    await main(tabB).getByRole('button', { name: START }).click();
    await expect(h2(tabB, 'Personal details')).toBeVisible();
    await main(page).getByRole('button', { name: START }).click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=personal`);
    await expect(h2(page, 'Personal details')).toBeVisible();
    await expect(main(page).locator('[role="alert"]')).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: START })).toHaveCount(0);
    expect((await apply.draftCounts()).drafts).toBe(1);
    expect(await newEvents(apply, 'application.draft_started', before)).toBe(1);
    await tabB.close();
  });

  test('TC-R1-59-56 (review) a draft that exists: the page goes to the first step that is not complete', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P1);
    await page.goto(W);
    await expect(main(page).getByRole('button', { name: START })).toBeEnabled();
    // Another tab starts the draft and saves step 1: the POST of this page answers 200.
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    const answer = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/application'),
    );
    await main(page).getByRole('button', { name: START }).click();
    expect((await answer).status()).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=service`);
    await expect(h2(page, 'Service')).toBeVisible();
  });

  test('TC-R1-59-57 (review) a draft that exists with each section complete: the page goes to the upload step', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P1);
    await page.goto(W);
    await expect(main(page).getByRole('button', { name: START })).toBeEnabled();
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    expect((await apply.save(page, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
    expect((await apply.save(page, 'education', 3, EDUCATION)).status()).toBe(200);
    await main(page).getByRole('button', { name: START }).click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=uploads`);
    await expect(h2(page, 'Photo, signature and documents')).toBeVisible();
  });

  test('TC-R1-59-06 a failed start: the page stays', async ({ page, drives, apply }) => {
    await drives.cand(page, P1);
    await page.goto(W);
    const cases = [
      { status: 503, body: { error: 'drive_unavailable' }, text: t('en', 'apply.unavailable') },
      { status: 500, body: {}, text: t('en', 'apply.start.failed') },
    ];
    for (const item of cases) {
      const label = String(item.status);
      await page.route(POST_URL, (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({
              status: item.status,
              contentType: 'application/json',
              body: JSON.stringify(item.body),
            })
          : route.continue(),
      );
      const button = main(page).getByRole('button', { name: START });
      await expect(button).toBeEnabled();
      await button.click();
      const notice = startCard(page).locator('[role="alert"]').filter({ hasText: item.text });
      await expect(notice, label).toBeVisible();
      await expect(page, label).toHaveURL(`${ORIGIN}${W}`);
      await expect(button, label).toBeEnabled();
      const text = await main(page).innerText();
      for (const bad of ['503', '500', 'drive_unavailable', 'Error']) {
        expect(text, `${label} ${bad}`).not.toContain(bad);
      }
      await page.unroute(POST_URL);
    }
    expect((await apply.draftCounts()).drafts).toBe(0);
  });

  test('TC-R1-59-07 a candidate who cannot apply', async ({ page, drives, apply }) => {
    await drives.cand(page, P2);
    await page.goto(W);
    const row = main(page)
      .locator('tbody tr')
      .filter({ has: page.locator('th', { hasText: 'State of domicile' }) });
    const badge = row.locator('.rb-badge');
    await expect(badge).toHaveText('Does not meet the rule');
    await expect(badge.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    await expect(main(page).getByText('You cannot apply to this advertisement.')).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Edit profile' })).toHaveAttribute(
      'href',
      '/profile',
    );
    await expect(main(page).getByRole('button', { name: START })).toHaveCount(0);
    await expect(main(page).locator('form')).toHaveCount(0);
    await expect(main(page)).not.toContainText('domicile_ur');
    expect((await apply.draftCounts()).drafts).toBe(0);
  });

  test('TC-R1-59-08 profile not complete', async ({ page, drives, apply }) => {
    await drives.cand(page, { ...P1, sections: ['personal'] });
    await page.goto(W);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText([NAME]);
    await expect(main(page).locator('dl.rb-strip')).toBeVisible();
    const notice = main(page)
      .locator('.rb-notice')
      .filter({ hasText: 'Your profile is not complete' });
    await expect(notice).toHaveText(
      /^Your profile is not complete\. Complete these sections to see if you can apply:/,
    );
    await expect(notice).toContainText('Address');
    await expect(notice).toContainText('Education');
    await expect(notice.locator('a[href="/profile"]')).toHaveCount(1);
    await expect(main(page).locator('table')).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: START })).toHaveCount(0);
    await expect(main(page).locator('form')).toHaveCount(0);
    expect((await apply.draftCounts()).drafts).toBe(0);
  });

  test('TC-R1-59-10 another candidate does not see the draft', async ({
    browser,
    page,
    drives,
    apply,
  }) => {
    const setup = await browser.newContext({ baseURL: ORIGIN });
    await draftD2(await setup.newPage(), drives, apply, P1);
    await setup.close();

    await drives.cand(page, { ...P1, name: 'RAHUL DAS' });
    for (const path of [W, `${W}?section=service`]) {
      await page.goto(path);
      await expect(h2(page, 'Start your application'), path).toBeVisible();
      await expect(main(page).getByRole('button', { name: START }), path).toBeVisible();
      await expect(main(page).locator('input:checked'), path).toHaveCount(0);
      const text = await main(page).innerText();
      expect(text, path).not.toContain('Draft saved');
      expect(text, path).not.toContain('ANANYA');
      await expect(main(page).locator('input[value="3"]'), path).toHaveCount(0);
    }
    const rows = await apply.draftRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.version).toBe(3);
  });
});
