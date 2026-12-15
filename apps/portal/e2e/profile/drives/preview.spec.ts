// The preview step in the browser (R1-16): the way from the upload step, the lock of the step, the
// groups with their Edit links, the checklist, the declaration and the place, and the errors before
// the request.
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { V1280 } from '../../helpers';
import { ORIGIN } from '../world';
import { W, draftD3, stepCard, stepper } from './layout-world';
import {
  CHECKS,
  PREVIEW,
  SI_POST,
  SI_PREVIEW,
  checkboxes,
  draftD4,
  draftD4s,
  openPreview,
  submitButton,
} from './submit-world';
import { T1, expect, test } from './upload-world';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function h2(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

const GROUPS = ['Personal details', 'Service', 'Education', 'Photo, signature and documents'];

test.describe('the preview step', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-16-10 from the upload step to the preview', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await upload.uploadStep(page);
    await main(page).getByRole('button', { name: 'Save and continue', exact: true }).click();
    await expect(page).toHaveURL(ORIGIN + PREVIEW);
    await expect(h2(page, 'Preview and submit')).toBeFocused();
    const items = stepper(page).locator('ol > li');
    await expect(items).toHaveCount(5);
    for (const index of [0, 1, 2, 3]) {
      await expect(items.nth(index).locator('.rb-hstep-state'), String(index)).toHaveText(
        'Completed',
      );
    }
    const five = items.nth(4);
    await expect(five).toHaveAttribute('aria-current', 'step');
    await expect(five.locator('.rb-hstep-state')).toHaveText('In progress');
    await expect(main(page).locator('#rb-apply-section')).toContainText('Step 5 of 5');
  });

  test('TC-R1-16-11 the locked preview cannot open by its URL', async ({ page, drives, apply }) => {
    await draftD3(page, drives, apply);
    await page.goto(PREVIEW);
    await expect(h2(page, 'Photo, signature and documents')).toBeVisible();
    // The upload step shows its 2 declaration boxes (R1-60); no box of the checklist shows.
    for (const name of CHECKS) {
      await expect(main(page).getByRole('checkbox', { name, exact: true })).toHaveCount(0);
    }
    await expect(main(page).getByRole('textbox', { name: 'Place' })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: 'Submit application' })).toHaveCount(0);
    const five = stepper(page).locator('ol > li').nth(4);
    await expect(five.locator('.rb-hstep-state')).toHaveText('Locked');
  });

  test('TC-R1-16-12 groups, values and Edit links', async ({ page, drives, apply, upload }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    const card = stepCard(page);
    const heads = await card.locator('h3').allTextContents();
    expect(heads.slice(0, 4)).toEqual(GROUPS);
    const sections = ['personal', 'service', 'education', 'uploads'];
    const edits = card.getByRole('link', { name: /^Edit / });
    await expect(edits).toHaveCount(4);
    for (const [index, group] of GROUPS.entries()) {
      const link = edits.nth(index);
      await expect(link).toHaveAccessibleName(`Edit ${group}`);
      await expect(link).toHaveText('Edit');
      await expect(link).toHaveAttribute('href', `${W}?section=${sections[index] ?? ''}`);
    }
    const values = await card.locator('dl.rb-preview-list dd').allTextContents();
    const trimmed = values.map((value) => value.trim());
    for (const value of [
      'ANANYA MONDAL',
      'SUBRATA MONDAL',
      'MITA MONDAL',
      '15 June 1995',
      'Male',
      'General',
      'West Bengal',
      'Home Guard',
      '3',
      '2011',
      'Yes',
      '2013',
    ]) {
      expect(trimmed, value).toContain(value);
    }
    for (const alt of ['Photograph that you uploaded', 'Signature that you uploaded']) {
      const image = card.getByRole('img', { name: alt, exact: true });
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }
    await expect(card.locator('dl.rb-preview-list input[name]')).toHaveCount(0);
  });

  test('TC-R1-16-13 an Edit link opens the step', async ({ page, drives, apply, upload }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    const before = (await apply.draftRows())[0]?.version;
    await stepCard(page).getByRole('link', { name: 'Edit Service', exact: true }).click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=service`);
    await expect(h2(page, 'Service')).toBeFocused();
    await expect(
      main(page)
        .getByRole('group', { name: 'Service group', exact: true })
        .getByRole('radio', { name: 'Home Guard' }),
    ).toBeChecked();
    await expect(
      main(page).getByRole('textbox', { name: 'Service: years', exact: true }),
    ).toHaveValue('3');
    expect((await apply.draftRows())[0]?.version).toBe(before);
  });

  test('TC-R1-16-15 checklist boxes and their texts', async ({ page, drives, apply, upload }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    const checklist = main(page).getByRole('group', { name: 'Checklist', exact: true });
    await expect(checklist).toContainText(t('en', 'preview.checklist.lead'));
    const boxes = checklist.getByRole('checkbox');
    await expect(boxes).toHaveCount(7);
    for (const [index, text] of CHECKS.entries()) {
      await expect(boxes.nth(index), text).toHaveAccessibleName(text);
      await expect(boxes.nth(index), text).not.toBeChecked();
    }
    await checklist.locator('label.rb-choice span').first().click();
    await expect(boxes.first()).toBeChecked();
  });

  test('TC-R1-16-16 declaration of the drive and the place', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    const items = stepCard(page).locator('ol.rb-declare-list > li');
    await expect(items).toHaveText(
      (['a', 'b', 'c', 'd', 'e'] as const).map((id) => t('en', `declaration.constable2024.${id}`)),
    );
    const agree = main(page).getByRole('checkbox', {
      name: 'I agree to the declaration above.',
      exact: true,
    });
    await expect(agree).not.toBeChecked();
    const place = main(page).getByRole('textbox', { name: 'Place' });
    await expect(place).toHaveAttribute('required', '');
    // No native maxlength (review fix 3): the page checks the length with parsePlace.
    await expect(place).not.toHaveAttribute('maxlength');
    await expect(place).toHaveValue('');
    await expect(main(page).locator('label[for="preview-place"]')).toContainText('*');

    // D4s: a new account with a draft of wbp_si_2024 (P1 is eligible: age 28 at 1 January 2024).
    await draftD4s(page, drives, apply, upload);
    await page.goto(SI_PREVIEW);
    await expect(checkboxes(page).first()).toBeVisible();
    await expect(stepCard(page).locator('ol.rb-declare-list > li')).toHaveText(
      (['a', 'b', 'c', 'd', 'e', 'f'] as const).map((id) => t('en', `declaration.si2024.${id}`)),
    );
    await expect(
      main(page).getByRole('checkbox', { name: `My post is ${SI_POST}`, exact: true }),
    ).toBeVisible();
  });

  test('TC-R1-16-17 errors before the request; focus on the summary', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST') posts.push(request.url());
    });
    await submitButton(page).click();
    const summary = main(page).locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('heading')).toHaveText('There are 3 problems');
    await expect(summary.getByRole('link')).toHaveText([
      'Tick each box of the checklist.',
      'Tick the declaration.',
      'Enter the place.',
    ]);
    await expect(main(page).locator('#preview-checklist-error')).toHaveText(
      'Tick each box of the checklist.',
    );
    await expect(main(page).locator('#preview-declaration-error')).toHaveText(
      'Tick the declaration.',
    );
    await expect(main(page).locator('#preview-place-error')).toHaveText('Enter the place.');
    await expect(main(page).locator('#preview-declaration')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(main(page).locator('#preview-place')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveTitle(/^Error: /);
    expect(posts).toEqual([]);
  });
});
