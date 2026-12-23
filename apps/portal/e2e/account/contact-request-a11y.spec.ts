// The accessibility of /contact-request and of the banner "This was not me" (R1-105 Task 16,
// TC-R1-105-87): axe on each state in the 3 themes, at 1280 px and 320 px, in the 2 languages; the
// keyboard only; and the reflow with text of 120 %. The answers of C that the page shows come from
// page.route; the banner comes from an open request.
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import { axeViolations, setDisplayCookies, THEMES, V1280, V320 } from '../helpers';
import { A1, ORIGIN } from '../profile/world';
import {
  A1_NUMBER,
  codeBoxes,
  CODES,
  codesOf,
  COMPLETE,
  confirm,
  mainButton,
  N1,
  pagePath,
  REFUSE,
  sendCodes,
  test,
  textOf,
  typeCodes,
  type Lang,
} from './contact-request-world';
import { summary } from './flows';
import { expect } from './support';

type Check = (state: string) => Promise<void>;

async function answer(page: Page, path: string, status: number, body?: unknown): Promise<void> {
  await page.route(`**${path}`, (route) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

// The states of /contact-request.
async function requestStates(page: Page, lang: Lang, check: Check): Promise<void> {
  const path = pagePath(lang, '/contact-request');
  await page.goto(path);
  // The button is disabled until the page is hydrated: its colours change after that.
  await expect(mainButton(page, textOf(lang, 'contactRequest.send'))).toBeEnabled();
  await check(`${path} empty`);
  await mainButton(page, textOf(lang, 'contactRequest.send')).click();
  await expect(summary(page)).toBeVisible();
  await check(`${path} with the error summary`);

  await answer(page, CODES, 202, { expiresInSeconds: 600, resendAfterSeconds: 60 });
  await sendCodes(page, lang);
  await check(`${path} with the 2 code fields`);
  await mainButton(page, textOf(lang, 'contactRequest.codes.submit')).click();
  await expect(summary(page).getByRole('link')).toHaveCount(2);
  await check(`${path} with 2 missing codes`);
  await answer(page, COMPLETE, 422, { error: 'otp_invalid', requestId: 'r' });
  await typeCodes(page, '123456', '123456');
  expect(await confirm(page, lang)).toBe(422);
  await expect(summary(page).getByRole('link')).toHaveCount(1);
  await check(`${path} with wrong codes`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, COMPLETE, 204);
  await typeCodes(page, '123456', '123456');
  await confirm(page, lang);
  await expect(page.locator('#contact-request-done-h2')).toBeFocused();
  await check(`${path} at the end`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
}

// The states of the banner on the dashboard, and the banner on the profile.
async function bannerStates(page: Page, lang: Lang, check: Check): Promise<void> {
  await page.goto(pagePath(lang, '/profile'));
  await expect(mainButton(page, textOf(lang, 'contactRequest.refuse'))).toBeEnabled();
  await check(`${pagePath(lang, '/profile')} with the banner`);
  const path = pagePath(lang, '/dashboard');
  await page.goto(path);
  await expect(mainButton(page, textOf(lang, 'contactRequest.refuse'))).toBeEnabled();
  await check(`${path} with the banner`);
  await mainButton(page, textOf(lang, 'contactRequest.refuse')).click();
  await expect(page.locator('#contact-request-banner-h2')).toBeFocused();
  await check(`${path} with the question`);
  await answer(page, REFUSE, 500, { error: 'internal_error', requestId: 'r' });
  await mainButton(page, textOf(lang, 'contactRequest.confirm.yes')).click();
  await expect(summary(page)).toBeVisible();
  await check(`${path} with an error`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, REFUSE, 204);
  await mainButton(page, textOf(lang, 'contactRequest.confirm.yes')).click();
  await expect(page.locator('#contact-request-banner-h2')).toHaveText(
    textOf(lang, 'contactRequest.ended.title'),
  );
  await check(`${path} with the ended request`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
}

// The button colours have a transition: axe reads the end colours.
async function transitionsEnded(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition)),
  );
}

for (const theme of THEMES) {
  test(`TC-R1-105-87 no axe violation in each state (${theme})`, async ({
    page,
    context,
    world,
    requests,
  }) => {
    test.setTimeout(300_000);
    const account = await world.seedAccount(A1);
    await requests.open(account.id, 'both');
    await world.logIn(page, A1);
    await setDisplayCookies(context, { theme }, ORIGIN);
    for (const viewport of [V1280, V320]) {
      await page.setViewportSize(viewport);
      const check: Check = async (state) => {
        await transitionsEnded(page);
        const name = `${theme} ${String(viewport.width)} px ${state}`;
        expect.soft(await axeViolations(page), name).toEqual([]);
      };
      for (const lang of ['en', 'bn'] as const) {
        await requestStates(page, lang, check);
        await bannerStates(page, lang, check);
      }
    }
  });
}

test('TC-R1-105-87 each state fits 320 px with text of 120 %', async ({
  page,
  context,
  world,
  requests,
}) => {
  test.setTimeout(120_000);
  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'both');
  await world.logIn(page, A1);
  await setDisplayCookies(context, { theme: 'light', size: '120' }, ORIGIN);
  await page.setViewportSize(V320);
  const check: Check = async (state) => {
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect.soft(wide, `${state}: a horizontal scroll`).toBe(false);
    expect.soft(await page.evaluate(findReflowProblems, V320.width), state).toEqual([]);
  };
  for (const lang of ['en', 'bn'] as const) {
    await requestStates(page, lang, check);
    await bannerStates(page, lang, check);
  }
});

test('TC-R1-105-87 the flow and "This was not me" work with the keyboard only', async ({
  page,
  world,
  requests,
}) => {
  test.setTimeout(90_000);
  const { keyboard } = page;
  // Tab until the focus is on the element. Each element on the way has the outline of 3 px.
  async function tabTo(selector: string): Promise<void> {
    for (let index = 0; index < 40; index += 1) {
      await keyboard.press('Tab');
      const focus = await page.evaluate((sel) => {
        const active = document.activeElement;
        if (active === null || active === document.body) return null;
        return { found: active.matches(sel), outline: getComputedStyle(active).outlineWidth };
      }, selector);
      expect(focus, `the focus after Tab ${String(index + 1)} to ${selector}`).not.toBeNull();
      expect(focus?.outline, selector).toBe('3px');
      if (focus?.found === true) return;
    }
    throw new Error(`the focus did not reach ${selector}`);
  }

  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'mobile');

  // The banner: the question, back to the button, the question again. The request stays open.
  await world.logIn(page, A1);
  await page.goto('/dashboard');
  await expect(mainButton(page, 'This was not me')).toBeEnabled();
  await tabTo('button[name=contact-request-refuse]');
  await keyboard.press('Enter');
  await expect(page.locator('#contact-request-banner-h2')).toBeFocused();
  await tabTo('button[name=contact-request-keep]');
  await keyboard.press('Space');
  await expect(page.locator('button[name=contact-request-refuse]')).toBeFocused();

  // The flow: the 2 errors with the links of the summary, then the 2 codes.
  await page.goto('/log-in');
  await page.context().clearCookies();
  await page.goto('/log-in');
  await tabTo('main a[href="/contact-request"]');
  await keyboard.press('Enter');
  await expect(page).toHaveURL(`${ORIGIN}/contact-request`);
  await expect(mainButton(page, textOf('en', 'contactRequest.send'))).toBeEnabled();
  await tabTo('#registrationNo');
  await keyboard.press('Enter');
  await expect(page.locator('.rb-errsum')).toBeFocused();
  await tabTo('.rb-errsum a[href="#registrationNo"]');
  await keyboard.press('Enter');
  await expect(page.locator('#registrationNo')).toBeFocused();
  await keyboard.type(A1_NUMBER);
  for (const [selector, text] of [
    ['#dob-day', '14'],
    ['#dob-month', '08'],
    ['#dob-year', '2003'],
  ] as const) {
    await tabTo(selector);
    await keyboard.type(text);
  }
  const before = (await world.messages()).length;
  await keyboard.press('Enter');
  await expect(page.locator('#contact-request-codes-h2')).toBeFocused();
  const [mobileCode, emailCode] = await codesOf(world, N1, A1.email, before);
  for (const name of ['mobileCode', 'emailCode'] as const) {
    const first = codeBoxes(page, name).first();
    await expect(first).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(first).toHaveAttribute('inputmode', 'numeric');
  }
  await tabTo('#mobileCode');
  await keyboard.type(mobileCode);
  await tabTo('#emailCode');
  await keyboard.type(emailCode);
  await keyboard.press('Enter');
  await expect(page.locator('#contact-request-done-h2')).toBeFocused();
  await tabTo('main a[href="/reset-password"]');
});
