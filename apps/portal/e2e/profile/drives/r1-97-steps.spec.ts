// The condensed application steps and the start page (R1-97 Task C3): an error and its correction,
// the values of the profile as a read card, the phone, a save after the last date, and the 4 states
// of the start page. The accounts and the data are synthetic.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page, Request } from '@playwright/test';
import { V375, axeViolations, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { APP, DBW, P1, P2, P6, T1, expect, test } from './apply-world';
import {
  NAME,
  SAVED,
  W,
  boxOf,
  cutTexts,
  draftD1,
  fillService,
  started,
  stepCard,
  stepper,
} from './layout-world';

const V1366 = { width: 1366, height: 768 };
const KP = 'kp_cons_2024';
const KP_PAGE = `/drives/${KP}/apply`;
// The last millisecond of kp_cons_2024, and the first moment after it.
const LAST = '2024-03-29T18:29:59.999Z';
const END = '2024-03-29T18:30:00.000Z';
const TEXTS =
  'h1, h2, h3, .rb-label, .rb-legend, .rb-rofield-text, .rb-strip dt, .rb-strip-value, .rb-hstep-name, .rb-hstep-state, .rb-btn, .rb-badge';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function h2(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

function save(page: Page): Locator {
  return main(page).getByRole('button', { name: 'Save and continue' });
}

function requests(page: Page, method: string): Request[] {
  const list: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === method) list.push(request);
  });
  return list;
}

test.describe('the condensed application steps', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1366);
  });

  test('TC-R1-97-66 an error, its correction, the saved time, the next step and the way back', async ({
    page,
    drives,
    apply,
  }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    const puts = requests(page, 'PUT');
    await fillService(page);
    await main(page).getByRole('textbox', { name: 'Service: years', exact: true }).fill('');
    await save(page).click();

    const summary = main(page).locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveCount(1);
    await expect(page.locator('#service_years')).toHaveAttribute('aria-invalid', 'true');
    expect(puts).toHaveLength(0);
    await summary.getByRole('link').click();
    await expect(page.locator('#service_years')).toBeFocused();
    await page.locator('#service_years').fill('3');
    await save(page).click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=education`);
    await expect(h2(page, 'Education')).toBeFocused();
    await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    expect(puts).toHaveLength(1);

    await stepper(page)
      .getByRole('link', { name: /Personal details/ })
      .click();
    await expect(h2(page, 'Personal details')).toBeVisible();
    await expect(stepCard(page).locator('.rb-readcard .rb-rofield-text')).toHaveText([
      '15 June 1995',
      'Male',
      'General',
      'West Bengal',
      'No',
    ]);
    // The words of the Eligibility check.
    await expect(main(page).locator('.rb-workspace-side tbody .rb-badge').first()).toHaveText(
      'Meets the rule',
    );
  });

  test('TC-R1-97-66 (look) 1 row of steps, 3 columns of read values, the button at the right', async ({
    page,
    drives,
    apply,
  }) => {
    await started(page, drives, apply, P6);
    for (const lang of ['en', 'bn'] as const) {
      await page.setViewportSize(V1366);
      await page.goto(lang === 'bn' ? `/bn${W}` : W);
      await expect(stepCard(page)).toBeVisible();
      // Each step name is on 1 line, and the steps are in 1 row.
      const steps = await stepper(page, lang)
        .locator('ol > li')
        .evaluateAll((items) =>
          items.map((item) => {
            const range = document.createRange();
            range.selectNodeContents(item.querySelector('.rb-hstep-name') as Element);
            const box = item.getBoundingClientRect();
            return { top: box.top, height: box.height, lines: range.getClientRects().length };
          }),
        );
      expect(new Set(steps.map((step) => step.top)).size, lang).toBe(1);
      expect(
        steps.map((step) => step.lines),
        lang,
      ).toEqual([1, 1, 1, 1, 1]);
      for (const step of steps) expect(step.height, lang).toBeLessThanOrEqual(54);

      const read = stepCard(page).locator('.rb-readcard .rb-rofield');
      const lefts = await read.evaluateAll((all) =>
        all.map((one) => Math.round(one.getBoundingClientRect().left)),
      );
      expect(new Set(lefts).size, lang).toBe(3);
      // A value that nobody can change has no lock box: the head of the card says where it is from.
      await expect(read.first().locator('.rb-rofield-value')).toHaveCSS('border-top-width', '0px');

      const foot = await boxOf(stepCard(page).locator('.rb-stepcard-foot'));
      const button = await boxOf(stepCard(page).locator('.rb-stepcard-foot button'));
      const note = await boxOf(stepCard(page).locator('.rb-stepcard-note'));
      expect(foot.right - button.right, lang).toBeLessThanOrEqual(20);
      expect(note.right, lang).toBeLessThan(button.left);
      expect(note.left - foot.left, lang).toBeLessThanOrEqual(20);
    }
    expect(await axeViolations(page)).toEqual([]);
  });

  test('TC-R1-97-66 (phone) "Step n of N", "All steps" and the names of the steps', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await started(page, drives, apply, P6);
    await page.setViewportSize(V375);
    await page.goto(W);
    await expect(
      stepper(page).getByText('Step 1 of 5: Personal details', { exact: true }),
    ).toBeVisible();
    await stepper(page).getByRole('button', { name: 'All steps' }).click();
    const names = stepper(page).locator('ol .rb-hstep-name');
    await expect(names).toHaveCount(5);
    for (const name of await names.all()) await expect(name).toBeVisible();

    for (const lang of ['en', 'bn'] as const) {
      for (const [width, size] of [
        [320, '120'],
        [375, '100'],
        [768, '100'],
        [768, '120'],
        [1024, '120'],
        [1366, '120'],
      ] as const) {
        const where = `${lang} ${String(width)} ${size}`;
        await setDisplayCookies(context, { size }, ORIGIN);
        await page.setViewportSize({ width, height: 768 });
        await page.goto(lang === 'bn' ? `/bn${W}` : W);
        await expect(page.locator('.rb-bar-panel[data-open]')).toBeAttached();
        if (width < 768) {
          await stepper(page, lang)
            .getByRole('button', { name: t(lang, 'stepper.allSteps') })
            .click();
        }
        expect.soft(await page.evaluate(findReflowProblems, width), where).toEqual([]);
        expect.soft(await cutTexts(page, TEXTS), where).toEqual([]);
        if (width >= 768 && size === '100') {
          const tops = await stepper(page, lang)
            .locator('ol > li')
            .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
          expect.soft(new Set(tops).size, where).toBe(1);
        }
        // No word of a step name breaks in the middle.
        const broken = await stepper(page, lang)
          .locator('.rb-hstep-name')
          .evaluateAll((all) =>
            all.flatMap((name) => {
              const node = name.firstChild;
              const text = node?.textContent ?? '';
              let from = 0;
              return text.split(' ').filter((word) => {
                const range = document.createRange();
                range.setStart(node as Node, from);
                range.setEnd(node as Node, from + word.length);
                from += word.length + 1;
                return new Set([...range.getClientRects()].map((box) => box.top)).size > 1;
              });
            }),
          );
        expect.soft(broken, where).toEqual([]);
      }
    }
  });

  test('TC-R1-97-67 a save after the last date is refused, and the draft is read-only after the load', async ({
    page,
    world,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    const input = await drives.cand(page, P1);
    expect((await apply.draft(page, KP)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {}, KP)).status()).toBe(200);
    await drives.setClock(LAST);
    await world.logIn(page, input);
    await page.goto(KP_PAGE);
    await expect(h2(page, 'Service')).toBeVisible();
    await fillService(page);
    const before = await apply.draftRows(KP);
    await drives.setClock(END);
    const answer = page.waitForResponse(
      (response) => response.request().method() === 'PUT' && response.url().includes(APP(KP)),
    );
    await save(page).click();
    expect((await answer).status()).toBe(409);
    const closed = t('en', 'apply.closed', { date: '29 March 2024, 11:59 pm' });
    await expect(main(page).locator('#rb-apply-closed')).toContainText(closed);
    expect(await apply.draftRows(KP)).toEqual(before);

    await page.reload();
    await expect(main(page).getByText(closed)).toBeVisible();
    await expect(main(page).locator('form, input, select, textarea')).toHaveCount(0);
    await expect(save(page)).toHaveCount(0);
    const head = `${await main(page).locator('.rb-la-title').innerText()} ${await stepper(page).innerText()}`;
    expect(head).toContain('29 March 2024, 11:59 pm');
    expect(head).not.toMatch(/\bopen\b/i);
  });
});

test.describe('the condensed start page', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1366);
  });

  test('TC-R1-97-68 a candidate who can apply: the table, the lead and 1 draft from 2 fast clicks', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P1);
    for (const path of [`/bn${W}`, W]) {
      await page.setViewportSize({ width: 320, height: 768 });
      await page.goto(path);
      await expect(main(page).locator('section.rb-start')).toBeVisible();
      expect(await page.evaluate(findReflowProblems, 320), path).toEqual([]);
      expect(await cutTexts(page, TEXTS), path).toEqual([]);
      // The result is below its rule, at the same left edge.
      const row = main(page).locator('section.rb-start tbody tr').first();
      const badge = await boxOf(row.locator('.rb-badge'));
      expect(Math.abs(badge.left - (await boxOf(row.locator('th'))).left), path).toBeLessThan(1);
    }
    await page.setViewportSize(V1366);
    const card = main(page).locator('section.rb-start');
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(NAME);
    await expect(card).toContainText(t('en', 'apply.start.lead'));
    await expect(card.locator('table thead th')).toHaveText(['Rule', 'Result']);
    const button = card.getByRole('button', { name: 'Start application' });
    await expect(button).toBeEnabled();
    // The button is at the right side of the foot of the card.
    expect((await boxOf(card)).right - (await boxOf(button)).right).toBeLessThanOrEqual(20);
    expect((await boxOf(card)).height).toBeLessThanOrEqual(245);

    const posts = requests(page, 'POST');
    await button.dblclick({ delay: 25 });
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=personal`);
    await expect(h2(page, 'Personal details')).toBeFocused();
    expect(posts.filter((post) => post.url().endsWith(APP(DBW)))).toHaveLength(1);
    expect((await apply.draftCounts()).drafts).toBe(1);
  });

  test('TC-R1-97-68 no Start: a candidate who cannot apply, a profile that is not complete, an unknown drive', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P2);
    await page.goto(W);
    const card = main(page).locator('section.rb-start');
    await expect(card.getByText('You cannot apply to this advertisement.')).toBeVisible();
    await expect(card.locator('table')).toHaveCount(1);
    // The link of the notice starts at the left edge of its text.
    await expect(card.getByRole('link', { name: 'Edit profile' })).toHaveCSS('padding-left', '0px');
    await expect(main(page).getByRole('button', { name: 'Start application' })).toHaveCount(0);
    await expect(card.locator('.rb-start-foot')).toHaveCount(0);

    await drives.cand(page, { ...P1, sections: ['personal'] });
    await page.goto(W);
    await expect(card.locator('.rb-notice')).toContainText('Your profile is not complete');
    await expect(card.locator('table')).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: 'Start application' })).toHaveCount(0);

    const answer = await page.goto('/drives/no_such_drive/apply');
    expect(answer?.status()).toBe(404);
    await expect(main(page).getByRole('button')).toHaveCount(0);
    expect((await apply.draftCounts()).drafts).toBe(0);
  });
});
