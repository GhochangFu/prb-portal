// The edit of a submitted application in the browser (R1-22, design §8.6): the links of "My
// applications", the edit page in layout A at 1280 px and on a phone, the double press, 2 windows
// of 1 browser, the Bengali page and the keyboard. Owner answer Q5 (b) of 2026-12-18: the page has
// an OTP field for the code of the SMS and one for the code of the e-mail. The drive is the synthetic t_edit_2024 with the
// dates of 2020 (planner decision P23). The test data is synthetic.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator } from '@playwright/test';
import { V1280, V390 } from '../../helpers';
import { expectHidden, expectShown, showButton } from '../../otp-field';
import { boxOf } from './layout-world';
import {
  DE,
  DE2,
  E1,
  E_MID,
  E_NAME,
  EDIT_API,
  MA,
  NUMBER,
  answerOf,
  editLinkOf,
  editNotice,
  editState,
  expect,
  heading,
  main,
  namedFields,
  openEdit,
  otpBoxes,
  plus,
  postsTo,
  saveButton,
  sendButton,
  test,
  typeCodes,
  wrongCode,
} from './edit-world';

const CLOSES = '14 April 2020, 11:59 pm';
const INTRO = `You can edit your application 1 time. The edit window closes on ${CLOSES}.`;
const SAVED = 'Your changes are saved. We will send you a new application PDF.';
const USED = 'You have used all your edits.';

function serviceYears(page: Parameters<typeof main>[0], lang: 'en' | 'bn' = 'en'): Locator {
  return main(page).getByRole('textbox', {
    name: lang === 'en' ? 'Service: years' : 'পরিষেবা: বছর',
    exact: true,
  });
}

test.describe('the edit of a submitted application', () => {
  test.beforeEach(async ({ page, edit }) => {
    await edit.drive(DE);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-22-74, TC-R1-151-12 edit flow at 1280 px', async ({ page, edit }) => {
    test.setTimeout(120_000);
    await edit.submitted(page, E1);
    const posts = postsTo(page);

    // MA: the 2 links of the application.
    await edit.copy();
    await page.goto(MA);
    await expect(main(page).getByRole('link', { name: /^Download the application/ })).toBeVisible();
    const link = editLinkOf(page);
    await expect(link).toBeVisible();
    expect(await link.getAttribute('href')).toMatch(/\/drives\/t_edit_2024\/apply\?section=edit$/);

    // WE in layout A.
    await openEdit(page);
    await expect(
      main(page).getByRole('navigation', { name: 'Breadcrumb', exact: true }),
    ).toBeVisible();
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(E_NAME);
    await expect(main(page).locator('dl.rb-strip')).toBeVisible();
    await expect(main(page).locator('.rb-workspace-side')).toBeVisible();
    await expect(heading(page)).toBeFocused();
    await expect(editState(page, INTRO)).toBeVisible();
    expect(await namedFields(page)).toEqual([
      'category',
      'class_x_year',
      'govt_organisation',
      'service_years',
    ]);

    await serviceYears(page).fill('5');
    await sendButton(page).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await expect(otpBoxes(page, 'email')).toHaveCount(6);
    await expect(main(page).getByRole('group', { name: 'OTP from the SMS' })).toBeVisible();
    await expect(main(page).getByRole('group', { name: 'OTP from the e-mail' })).toBeVisible();
    // R1-151: the 2 codes are hidden, and each field has its own button.
    await expectHidden(otpBoxes(page), 'SMS');
    await expectHidden(otpBoxes(page, 'email'), 'e-mail');
    await showButton(otpBoxes(page)).click();
    await expectShown(otpBoxes(page), 'SMS');
    await expectHidden(otpBoxes(page, 'email'), 'e-mail');
    await typeCodes(page, await edit.codes(E1));
    await saveButton(page).click();
    await expect(editNotice(page)).toBeFocused();
    await expect(editNotice(page)).toHaveText(SAVED);
    await expect(answerOf(page, 'Service: years')).toHaveText('5');
    await expect(editState(page, USED)).toBeVisible();
    await expect(main(page).locator('input[name]')).toHaveCount(0);
    expect(posts.filter((path) => path === EDIT_API(DE))).toHaveLength(1);

    // The 1 edit is used: MA has no edit link (R1-84); the PDF link stays.
    await edit.copy();
    await page.goto(MA);
    await expect(main(page).getByRole('link', { name: /^Download the application/ })).toBeVisible();
    await expect(editLinkOf(page)).toHaveCount(0);
  });

  test('TC-R1-22-75 edit flow at 390 px', async ({ page, edit }) => {
    test.setTimeout(120_000);
    await edit.submitted(page, E1);
    await page.setViewportSize(V390);
    await openEdit(page);
    await expect(editState(page, INTRO)).toBeVisible();
    const sizes = async (label: string): Promise<void> => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(390);
      expect(await page.evaluate(findReflowProblems, 390), label).toEqual([]);
    };
    await sizes('before the OTP');
    await serviceYears(page).fill('5');
    const send = sendButton(page);
    await send.click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await expect(otpBoxes(page, 'email')).toHaveCount(6);
    await sizes('with the OTP fields');
    const targets: [string, Locator][] = [
      ['Send OTP', send],
      ['Save changes', saveButton(page)],
      ...(['sms', 'email'] as const).flatMap((channel) =>
        [0, 1, 2, 3, 4, 5].map((index): [string, Locator] => [
          `${channel} OTP box ${String(index + 1)}`,
          otpBoxes(page, channel).nth(index),
        ]),
      ),
    ];
    for (const [label, target] of targets) {
      const box = await boxOf(target);
      expect(box.width, label).toBeGreaterThanOrEqual(44);
      expect(box.height, label).toBeGreaterThanOrEqual(44);
    }
    await typeCodes(page, await edit.codes(E1));
    await saveButton(page).click();
    await expect(editNotice(page)).toBeFocused();
    await expect(editNotice(page)).toHaveText(SAVED);
    await expect(answerOf(page, 'Service: years')).toHaveText('5');
    await expect(editState(page, USED)).toBeVisible();
    await sizes('after the save');
  });

  test('TC-R1-22-78 a double press sends 1 request', async ({ page, edit }) => {
    await edit.submitted(page, E1);
    const posts = postsTo(page);
    await openEdit(page);
    await serviceYears(page).fill('5');
    const before = await edit.messageCount();
    await sendButton(page).dblclick();
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeCodes(page, await edit.codes(E1, before));
    await saveButton(page).dblclick();
    await expect(editNotice(page)).toHaveText(SAVED);
    expect(posts.filter((path) => path === `${EDIT_API(DE)}/otp`)).toHaveLength(1);
    expect(posts.filter((path) => path === EDIT_API(DE))).toHaveLength(1);
    expect(await edit.otpMessages(E1, before)).toBe(1);
    expect(await edit.otpMessages(E1, before, 'email')).toBe(1);
    expect(await edit.editRows(DE)).toHaveLength(1);
    const view = await page.request.get(EDIT_API(DE));
    expect(view.status()).toBe(200);
    expect(((await view.json()) as { editsUsed: number }).editsUsed).toBe(1);
  });

  test('TC-R1-22-79 2 windows: the second save loads the latest answers', async ({
    page,
    context,
    edit,
  }) => {
    test.setTimeout(120_000);
    await edit.drive(DE2);
    await edit.submitted(page, E1, DE2);
    const other = await context.newPage();
    await other.setViewportSize(V1280);
    await openEdit(page, 'en', DE2);
    await openEdit(other, 'en', DE2);

    // Window A saves the service years 5.
    await serviceYears(page).fill('5');
    await sendButton(page).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeCodes(page, await edit.codes(E1));
    await saveButton(page).click();
    await expect(editNotice(page)).toHaveText(SAVED);

    // Window B still shows version 1; a new code after the resend wait.
    await edit.setClock(plus(E_MID, 61));
    await serviceYears(other).fill('7');
    const before = await edit.messageCount();
    await sendButton(other).click();
    await expect(otpBoxes(other)).toHaveCount(6);
    await typeCodes(other, await edit.codes(E1, before));
    await saveButton(other).click();
    await expect(editNotice(other)).toBeFocused();
    await expect(editNotice(other)).toHaveText(t('en', 'apply.changed'));
    await expect(serviceYears(other)).toHaveValue('5');
    await expect(
      editState(
        other,
        `You can edit your application 1 more time. The edit window closes on ${CLOSES}.`,
      ),
    ).toBeVisible();
    await other.close();
  });

  for (const viewport of [V1280, V390]) {
    const width = viewport.width;

    test(`TC-R1-22-81 Bengali edit page (${String(width)} px)`, async ({ page, edit }) => {
      test.setTimeout(120_000);
      await edit.submitted(page, E1);
      await page.setViewportSize(viewport);
      await openEdit(page, 'bn');
      await expect(heading(page, 'bn')).toHaveText(t('bn', 'edit.title'));
      const intro = editState(page, new RegExp(`^${t('bn', 'edit.left.one')} `));
      await expect(intro).toBeVisible();
      await expect(intro).toContainText('১৪ এপ্রিল ২০২০');
      await expect(main(page)).toContainText(NUMBER);
      await expect(sendButton(page, 'bn')).toBeVisible();
      expect(await page.evaluate(findReflowProblems, width)).toEqual([]);

      await main(page)
        .getByRole('textbox', { name: 'সংস্থার নাম', exact: true })
        .fill('কলকাতা পুলিশ');
      await sendButton(page, 'bn').click();
      await expect(otpBoxes(page)).toHaveCount(6);
      await expect(otpBoxes(page, 'email')).toHaveCount(6);
      await expect(
        main(page).getByRole('group', { name: t('bn', 'edit.otpEmailLabel') }),
      ).toBeVisible();
      await expect(saveButton(page, 'bn')).toBeVisible();
      await typeCodes(page, await edit.codes(E1));
      await saveButton(page, 'bn').click();
      await expect(editNotice(page)).toBeFocused();
      await expect(editNotice(page)).toHaveText(t('bn', 'edit.saved'));
      await expect(editState(page, t('bn', 'edit.used'))).toBeVisible();
      expect(await page.evaluate(findReflowProblems, width)).toEqual([]);

      const view = await page.request.get(EDIT_API(DE));
      const body = (await view.json()) as { view: { values: Record<string, unknown> } };
      expect(body.view.values.govt_organisation).toBe('কলকাতা পুলিশ');
    });
  }

  test('TC-R1-22-83 keyboard only', async ({ page, edit }) => {
    test.setTimeout(120_000);
    await edit.submitted(page, E1);
    await openEdit(page);
    const outlines: string[] = [];
    const stop = async (): Promise<string> => {
      const focus = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (active === null || active === document.body) return null;
        const style = getComputedStyle(active);
        const what = `${active.tagName} ${active.getAttribute('name') ?? ''} ${active.textContent.trim().slice(0, 30)}`;
        return {
          what,
          outline: `${style.outlineWidth} ${style.outlineStyle}`,
          name: active.getAttribute('name'),
        };
      });
      if (focus === null) return '';
      outlines.push(`${focus.what}: ${focus.outline}`);
      expect.soft(focus.outline, focus.what).toBe('3px solid');
      return focus.what;
    };
    /** Tab until the target has the focus (at most 80 stops); each stop has the outline. */
    const tabTo = async (target: Locator): Promise<void> => {
      for (let count = 0; count < 80; count += 1) {
        await page.keyboard.press('Tab');
        await stop();
        if (await target.evaluate((element) => element === document.activeElement)) return;
      }
      throw new Error('the target never got the focus');
    };

    await tabTo(serviceYears(page));
    await page.keyboard.press('Control+A');
    await page.keyboard.type('5');
    await tabTo(sendButton(page));
    await page.keyboard.press('Enter');
    await expect(otpBoxes(page).first()).toBeFocused();
    const codes = await edit.codes(E1);
    await page.keyboard.type(wrongCode(codes.sms));
    await tabTo(otpBoxes(page, 'email').first());
    await page.keyboard.type(codes.email);
    await tabTo(saveButton(page));
    await page.keyboard.press('Enter');
    await expect(otpBoxes(page).first()).toBeFocused();
    await expect(main(page).getByText(t('en', 'edit.error.otp'), { exact: true })).toBeVisible();
    await page.keyboard.type(codes.sms);
    await tabTo(saveButton(page));
    await page.keyboard.press('Enter');
    await expect(editNotice(page)).toBeFocused();
    await expect(editNotice(page)).toHaveText(SAVED);
    expect(outlines.length).toBeGreaterThan(0);
  });
});
