// R1-151 point 1 in the browser: each OTP of the account pages is hidden at the start, 1 button
// shows and hides it, and the correct code goes on. Invented candidates only.
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import { axeViolations, setDisplayCookies, THEMES, V1280, V390 } from '../helpers';
import { expectHidden, expectShown, showButton } from '../otp-field';
import { A1, ORIGIN } from '../profile/world';
import {
  codeBoxes,
  codesOf,
  confirm,
  N1 as NEW_MOBILE,
  sendCodes,
  test as requestTest,
  typeCodes,
} from './contact-request-world';
import { fillBirthDate, fillSignUpDetails, otpBoxes, typeOtp } from './flows';
import { codeFor, expect, N1, test } from './support';

function mainButton(page: Page, name: string) {
  return page.getByRole('main').getByRole('button', { name, exact: true });
}

function valuesOf(page: Page): Promise<string> {
  return otpBoxes(page).evaluateAll((all) =>
    all.map((box) => (box as HTMLInputElement).value).join(''),
  );
}

for (const viewport of [V1280, V390]) {
  for (const theme of THEMES) {
    test(`TC-R1-151-11 the OTP of the sign-up by keyboard (${String(viewport.width)} px, ${theme})`, async ({
      page,
      context,
      world,
    }) => {
      test.setTimeout(60_000);
      const phone = viewport.width < 768;
      await setDisplayCookies(context, { theme, size: phone ? '120' : '100' }, ORIGIN);
      await page.setViewportSize(viewport);
      await fillSignUpDetails(page, N1);
      const before = (await world.messages()).length;
      await mainButton(page, 'Send OTP').click();
      const boxes = otpBoxes(page);
      await expectHidden(boxes, 'at the start');

      // The digits go in by the keyboard and stay hidden. The value is not in the markup.
      const code = await codeFor(world, `+91${N1.mobile}`, before);
      await boxes.first().focus();
      await page.keyboard.type(code);
      expect(await valuesOf(page)).toBe(code);
      await expectHidden(boxes, 'after the digits');
      expect(await boxes.evaluateAll((all) => all.map((box) => box.getAttribute('value')))).toEqual(
        Array(6).fill(null),
      );

      // Backspace, the arrow keys, Tab and Shift+Tab act as before.
      await expect(boxes.nth(5)).toBeFocused();
      await page.keyboard.press('Backspace');
      await page.keyboard.press('Backspace');
      await expect(boxes.nth(4)).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(boxes.nth(4)).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(boxes.nth(3)).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(boxes.nth(5)).toBeFocused();
      await page.keyboard.type(code.slice(5));
      expect(await valuesOf(page)).toBe(code);

      // Tab gets to the button. Space shows the digits and does not send the form.
      const show = showButton(boxes);
      await page.keyboard.press('Tab');
      await expect(show).toBeFocused();
      await page.keyboard.press('Space');
      await expectShown(boxes, 'after Space');
      expect(await valuesOf(page)).toBe(code);
      const box = await show.boundingBox();
      const target = phone ? 44 : 24;
      expect(box?.width).toBeGreaterThanOrEqual(target);
      expect(box?.height).toBeGreaterThanOrEqual(target);
      expect(await page.evaluate(findReflowProblems, viewport.width)).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);
      await page.keyboard.press('Space');
      await expectHidden(boxes, 'hidden again');
      // TC-R1-151-03: Enter on the button also does not send the form.
      await page.keyboard.press('Enter');
      await expectShown(boxes, 'after Enter');
      await page.keyboard.press('Enter');
      await expectHidden(boxes, 'hidden after Enter');
      expect(await valuesOf(page)).toBe(code);
      expect(await axeViolations(page)).toEqual([]);

      await mainButton(page, 'Verify').click();
      await expect(page.locator('#email')).toBeVisible();
    });
  }
}

test('TC-R1-151-12 the OTP of the password reset; a new code is hidden again', async ({
  page,
  world,
  accounts,
}) => {
  test.setTimeout(60_000);
  await world.seedAccount(A1);
  await page.goto('/reset-password');
  await page.locator('#login').fill(A1.mobile);
  await fillBirthDate(page, A1.dateOfBirth);
  await page.clock.install();
  await mainButton(page, 'Send OTP').click();
  const boxes = otpBoxes(page);
  await expectHidden(boxes, 'at the start');
  await showButton(boxes).click();
  await expectShown(boxes, 'after the button');

  await accounts.clearOtpCooldowns();
  await page.clock.runFor(61_000);
  const before = (await world.messages()).length;
  await mainButton(page, 'Resend OTP').click();
  const code = await codeFor(world, `+91${A1.mobile}`, before);
  await expectHidden(boxes, 'after the new code');
  await typeOtp(page, code);
  await mainButton(page, 'Verify').click();
  await expect(page.locator('#confirm')).toBeVisible();
});

test('TC-R1-151-12 the 2 OTPs of the change of the mobile number', async ({ page, world }) => {
  test.setTimeout(60_000);
  const next = '9876500021';
  await world.seedAccount(A1);
  await world.logIn(page, A1);
  await page.goto('/account/change-mobile');
  await page.getByRole('main').getByRole('textbox').first().fill(next);
  await mainButton(page, 'Continue').click();
  for (const [step, to] of [
    ['step 1', `+91${A1.mobile}`],
    ['step 2', `+91${next}`],
  ] as const) {
    const before = (await world.messages()).length;
    await mainButton(page, 'Send OTP').click();
    const boxes = otpBoxes(page);
    await expectHidden(boxes, step);
    await showButton(boxes).click();
    await expectShown(boxes, step);
    await typeOtp(page, await codeFor(world, to, before));
    await mainButton(page, 'Verify').click();
    await expect(boxes, step).toHaveCount(0);
  }
  await expect(page.getByRole('main')).toContainText('98765 00021');
});

requestTest('TC-R1-151-12 the 2 OTPs of the contact request', async ({ page, world, requests }) => {
  requestTest.setTimeout(60_000);
  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'mobile');
  await page.goto('/contact-request');
  const before = (await world.messages()).length;
  await sendCodes(page);
  const [mobile, email] = [codeBoxes(page, 'mobileCode'), codeBoxes(page, 'emailCode')];
  await expectHidden(mobile, 'mobile');
  await expectHidden(email, 'e-mail');
  // Each field has its own button.
  await showButton(mobile).click();
  await expectShown(mobile, 'mobile');
  await expectHidden(email, 'e-mail');
  const codes = await codesOf(world, NEW_MOBILE, A1.email, before);
  await typeCodes(page, codes[0], codes[1]);
  expect(await confirm(page)).toBe(204);
});
