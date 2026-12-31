// The live password rule of step 3 of the sign-up and of the reset page (R1-97, package D): the line "At least 10
// characters" below the password box changes with each key, with no request. The check at the submit
// and the check of the server do not change.
import { readFile } from 'node:fs/promises';
import type { BrowserContext, Locator, Page, Request } from '@playwright/test';
import bn from '../../i18n/account.bn.json' with { type: 'json' };
import en from '../../i18n/account.en.json' with { type: 'json' };
import { expectLook } from '../look';
import { PORTAL_LOG } from '../portal-server';
import { ORIGIN } from '../profile/world';
import { fillBirthDate, otpBoxes, signUpToStep3, typeOtp } from './flows';
import { record } from './recorder';
import { expect, N1, test } from './support';

type Lang = 'en' | 'bn';

const REG_COMPLETE = '/candidate/v1/registration/complete';
const LENGTH = { en: 'At least 10 characters', bn: 'অন্তত ১০টি অক্ষর' } as const;

function textsOf(lang: Lang): typeof en {
  return lang === 'bn' ? bn : en;
}

const box = (page: Page): Locator => page.locator('#password');
const confirm = (page: Page): Locator => page.locator('#confirm');
const line = (page: Page): Locator => page.locator('#password-rule');

function mainButton(page: Page, name: string): Locator {
  return page.getByRole('main').getByRole('button', { name, exact: true });
}

/** The 2 other hints (personal data, other website) and the colour of the hint. */
async function hintOf(page: Page, lang: Lang = 'en'): Promise<string> {
  await expect(page.locator('#password-hint')).toHaveText(textsOf(lang)['account.password.rules']);
  return page.locator('#password-hint').evaluate((hint) => getComputedStyle(hint).color);
}

/** The answers of the services for a registration up to step 3: no code and no wait. */
async function answerRegistration(context: BrowserContext): Promise<void> {
  const answers: readonly [string, number, object | undefined][] = [
    ['otp/request', 202, { expiresInSeconds: 600, resendAfterSeconds: 60 }],
    ['otp/verify', 200, { verified: true, verificationToken: 'token-of-the-look-test' }],
    [
      'registration/start',
      201,
      { registrationId: 'registration-of-the-look-test', expiresInSeconds: 1800 },
    ],
    ['registration/email', 204, undefined],
  ];
  for (const [path, status, body] of answers) {
    await context.route(`**/candidate/v1/${path}`, (route) =>
      route.fulfill({ status, ...(body === undefined ? {} : { json: body }) }),
    );
  }
}

/** Steps 1 and 2 with answerRegistration(). The page is on /sign-up or /bn/sign-up. */
async function quickStep3(page: Page, lang: Lang): Promise<void> {
  const texts = textsOf(lang);
  const codeStep = async (): Promise<void> => {
    await mainButton(page, texts['account.action.sendOtp']).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeOtp(page, '123456');
    await mainButton(page, texts['account.action.verify']).click();
  };
  await page.locator('#name').fill(N1.name);
  await page.locator('#dob-day').fill('20');
  await page.locator('#dob-month').fill('05');
  await page.locator('#dob-year').fill('2004');
  await page.locator('#mobile').fill(N1.mobile);
  await codeStep();
  await page.locator('#email').fill(N1.email);
  await codeStep();
  await expect(box(page)).toBeVisible();
}

/** The answers of the services for a password reset up to the password step. */
async function answerReset(context: BrowserContext): Promise<void> {
  const answers: readonly [string, number, object][] = [
    ['otp', 202, { expiresInSeconds: 600, resendAfterSeconds: 60 }],
    ['verify', 200, { verified: true, verificationToken: 'token-of-the-look-test' }],
  ];
  for (const [path, status, json] of answers) {
    await context.route(`**/candidate/v1/password-reset/${path}`, (route) =>
      route.fulfill({ status, json }),
    );
  }
}

/** The code step with answerReset(). The page is on /reset-password or /bn/reset-password. */
async function quickResetPassword(page: Page, lang: Lang): Promise<void> {
  const texts = textsOf(lang);
  await page.locator('#login').fill(N1.mobile);
  await fillBirthDate(page, '2003-08-14');
  await mainButton(page, texts['account.action.sendOtp']).click();
  await expect(otpBoxes(page)).toHaveCount(6);
  await typeOtp(page, '123456');
  await mainButton(page, texts['account.action.verify']).click();
  await expect(box(page)).toBeVisible();
}

/** The next Tab starts at the top of the page, not at the heading of the step. */
async function focusTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
  });
}

/** The line: the text with its word, the icon and the colour. */
async function expectRule(page: Page, met: boolean, lang: Lang = 'en'): Promise<void> {
  const word = textsOf(lang)[met ? 'account.password.rule.met' : 'account.password.rule.notMet'];
  await expect(line(page)).toHaveText(`${LENGTH[lang]} ${word}`);
  await expect(line(page)).toHaveClass(met ? 'rb-pwrule rb-pwrule-met' : 'rb-pwrule');
  await expect(line(page).locator('svg')).toHaveCount(1);
  const [colour, token] = await line(page).evaluate(
    (element, name) => {
      const probe = document.createElement('i');
      document.body.append(probe);
      probe.style.setProperty('color', `var(${name})`);
      const wanted = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(element).color, wanted];
    },
    met ? '--success-text' : '--ink-muted',
  );
  expect(colour).toBe(token);
}

/** The requests of the page from now on. */
function requestsOf(page: Page): Request[] {
  const list: Request[] = [];
  page.on('request', (req) => list.push(req));
  return list;
}

test.describe('the live password rule', () => {
  for (const lang of ['en', 'bn'] as const) {
    test(`TC-R1-97-78 the rule turns green while the candidate types (${lang})`, async ({
      page,
      world,
    }) => {
      await page.goto(lang === 'bn' ? '/bn/sign-up' : '/sign-up');
      await signUpToStep3(page, world, N1);
      const requests = requestsOf(page);
      await expectRule(page, false, lang);
      const icon = await line(page).locator('svg').innerHTML();
      await box(page).click();
      await page.keyboard.type('Abcdefgh1');
      await expectRule(page, false, lang);
      await page.keyboard.type('2');
      await expectRule(page, true, lang);
      expect(await line(page).locator('svg').innerHTML()).not.toBe(icon);
      await page.keyboard.press('Backspace');
      await expectRule(page, false, lang);
      expect(await line(page).locator('svg').innerHTML()).toBe(icon);
      expect(requests.map((req) => req.url())).toEqual([]);
    });
  }

  test('TC-R1-97-81 paste, fill, show and clear', async ({ page, context, world }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
    await signUpToStep3(page, world, N1);
    // Paste 12 letters.
    await page.evaluate(() => navigator.clipboard.writeText('Abcdefgh1234'));
    await box(page).click();
    await page.keyboard.press('ControlOrMeta+v');
    await expect(box(page)).toHaveValue('Abcdefgh1234');
    await expectRule(page, true);
    // Clear the box.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await expect(box(page)).toHaveValue('');
    await expectRule(page, false);
    // A password manager: a value and an input event, with no key.
    await box(page).fill('Monsoon-Window-88');
    await expectRule(page, true);
    // Show and Hide.
    const eye = page.locator('.rb-field', { has: box(page) }).locator('.rb-eye');
    for (const type of ['text', 'password']) {
      await eye.click();
      await expect(box(page)).toHaveAttribute('type', type);
      await expect(box(page)).toHaveValue('Monsoon-Window-88');
      await expectRule(page, true);
    }
    // The shown box is the same box: the rule still follows it.
    await eye.click();
    await box(page).fill('Monsoon');
    await expectRule(page, false);
    await eye.click();
    await expect(box(page)).toHaveValue('Monsoon');
    await expectRule(page, false);
  });

  test('TC-R1-97-82 the errors come at the submit only', async ({ page, world, accounts }) => {
    await signUpToStep3(page, world, N1);
    const requests = requestsOf(page);
    const create = mainButton(page, en['account.signUp.create']);
    const noError = async (): Promise<void> => {
      await expect(page.locator('main [aria-invalid="true"], main .rb-error')).toHaveCount(0);
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    };
    await box(page).click();
    await page.keyboard.type('Abcdefgh1');
    await noError();
    await box(page).fill('');
    await box(page).pressSequentially('riya-das-pass');
    await confirm(page).pressSequentially('other');
    await noError();

    const cases = [
      ['Abcdefgh1', 'Abcdefgh1', false, 'password', 'account.error.passwordTooShort'],
      ['a'.repeat(129), 'a'.repeat(129), true, 'password', 'account.error.passwordTooLong'],
      ['riya-das-pass', 'riya-das-pass', true, 'password', 'account.error.passwordPersonalData'],
      ['Abcdefgh12', 'Abcdefgh13', true, 'confirm', 'account.error.passwordMismatch'],
    ] as const;
    for (const [password, second, met, field, key] of cases) {
      await box(page).fill(password);
      await confirm(page).fill(second);
      await expectRule(page, met);
      await create.click();
      await expect(page.locator(`#${field}-error`)).toHaveText(en[key]);
      await expect(page.locator('main [aria-invalid="true"]')).toHaveCount(1);
      await expect(page.locator(`#${field}`)).toHaveAttribute('aria-invalid', 'true');
      await expectRule(page, met);
    }
    expect(requests.map((req) => req.url())).toEqual([]);
    expect(await accounts.accountRows()).toHaveLength(0);
  });

  test('TC-R1-97-84 a 422 clears the boxes and the rule; 2 fast clicks make 1 account', async ({
    page,
    world,
    accounts,
  }) => {
    await signUpToStep3(page, world, N1);
    const completes: Request[] = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname === REG_COMPLETE) completes.push(req);
    });
    const create = page.locator('main form button[type="submit"]');
    const fillBoth = async (): Promise<void> => {
      await box(page).fill(N1.password);
      await confirm(page).fill(N1.password);
      await expectRule(page, true);
    };

    // The server refuses the password (the browser sends another one).
    await page.route(
      `**${REG_COMPLETE}`,
      async (route) => {
        const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
        await route.continue({ postData: JSON.stringify({ ...body, password: 'Abcdefgh1' }) });
      },
      { times: 1 },
    );
    await fillBoth();
    await create.dblclick();
    await expect(page.locator('#password-error')).toHaveText(en['account.error.passwordTooShort']);
    await expect(box(page)).toHaveValue('');
    await expect(confirm(page)).toHaveValue('');
    await expectRule(page, false);
    expect(completes).toHaveLength(1);
    expect(await accounts.accountRows()).toHaveLength(0);

    // The rule follows the new boxes.
    await fillBoth();
    await create.dblclick();
    await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
    expect(completes).toHaveLength(2);
    expect(await accounts.accountRows()).toHaveLength(1);
  });

  test('TC-R1-97-85 the password is in no text, URL, storage, console or log', async ({
    page,
    context,
    world,
    accounts,
  }) => {
    const rec = record(context);
    await page.goto('/log-in');
    await signUpToStep3(page, world, N1);
    const requests = requestsOf(page);
    const typed = 'Terracotta-Kite-41';
    rec.addSecret(typed);
    // The first 10 letters: no part of the password is in a message.
    rec.addSecret(typed.slice(0, 10));
    const live = page.locator('#password-rule + [role="status"]');
    await expect(live).toHaveText('');
    await box(page).pressSequentially(typed);
    await expect(live).toHaveText('The password has 10 characters or more.');
    await confirm(page).pressSequentially(typed);
    await box(page).press('Backspace');
    await expect(page).toHaveURL(`${ORIGIN}/sign-up`);
    expect(requests.map((req) => req.url())).toEqual([]);
    const noLeak = async (): Promise<void> => {
      await rec.expectNoLeak(await accounts.logs());
      const portalLog = await readFile(PORTAL_LOG, 'utf8');
      expect(portalLog.includes(typed.slice(0, 10)), 'the portal log').toBe(false);
    };
    await noLeak();
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/log-in`);
    await noLeak();
    await page.goForward();
    await expect(page).toHaveURL(`${ORIGIN}/sign-up`);
    await expect(page.locator('#name')).toBeVisible();
    await expect(box(page)).toHaveCount(0);
    await noLeak();
  });

  test('TC-R1-97-86 the hints and the description of the box in the 3 states', async ({
    page,
    context,
  }) => {
    await answerRegistration(context);
    for (const lang of ['en', 'bn'] as const) {
      await page.goto(lang === 'bn' ? '/bn/sign-up' : '/sign-up');
      await quickStep3(page, lang);
      const colour = await hintOf(page, lang);
      const { 'account.password.rules': hint } = textsOf(lang);
      const word = (met: boolean): string =>
        textsOf(lang)[met ? 'account.password.rule.met' : 'account.password.rule.notMet'];
      await expect(box(page)).toHaveAccessibleDescription(`${hint} ${LENGTH[lang]} ${word(false)}`);
      await box(page).fill('Abcdefgh12');
      await expectRule(page, true, lang);
      expect(await hintOf(page, lang)).toBe(colour);
      await expect(box(page)).toHaveAccessibleDescription(`${hint} ${LENGTH[lang]} ${word(true)}`);
      await box(page).fill('Abcdefgh1');
      await mainButton(page, textsOf(lang)['account.signUp.create']).click();
      const error = textsOf(lang)['account.error.passwordTooShort'];
      await expect(box(page)).toHaveAccessibleDescription(
        `${hint} ${LENGTH[lang]} ${word(false)} ${error}`,
      );
      expect(await hintOf(page, lang)).toBe(colour);
    }
  });

  for (const lang of ['en', 'bn'] as const) {
    test(`TC-R1-97-86 the reset page has the same live rule (${lang})`, async ({
      page,
      context,
    }) => {
      const texts = textsOf(lang);
      await answerReset(context);
      await page.goto(lang === 'bn' ? '/bn/reset-password' : '/reset-password');
      await quickResetPassword(page, lang);
      const requests = requestsOf(page);
      const { 'account.password.rules': hint } = texts;
      const description = (met: boolean): string =>
        `${hint} ${LENGTH[lang]} ${texts[met ? 'account.password.rule.met' : 'account.password.rule.notMet']}`;
      await expectRule(page, false, lang);
      await expect(box(page)).toHaveAccessibleDescription(description(false));
      await box(page).click();
      await page.keyboard.type('Abcdefgh1');
      await expectRule(page, false, lang);
      await page.keyboard.type('2');
      await expectRule(page, true, lang);
      await expect(box(page)).toHaveAccessibleDescription(description(true));
      await page.keyboard.press('Backspace');
      await expectRule(page, false, lang);
      // The errors come at the submit only, and a short password sends no request.
      await expect(page.locator('main [aria-invalid="true"], main .rb-error')).toHaveCount(0);
      await mainButton(page, texts['account.reset.submit']).click();
      await expect(box(page)).toHaveAccessibleDescription(
        `${description(false)} ${texts['account.error.passwordTooShort']}`,
      );
      expect(requests.map((req) => req.url())).toEqual([]);
    });
  }

  test('TC-R1-97-86 LOOK(reset password step), rule error', async ({ context }) => {
    test.setTimeout(300_000);
    await answerReset(context);
    await expectLook(
      context,
      {
        origin: ORIGIN,
        path: (lang) => (lang === 'bn' ? '/bn/reset-password' : '/reset-password'),
        // The card has no navy or orange ground.
        inverse: ':not(*)',
        bordered: '.rb-account-card',
        known: {
          lowLines: '#reset-password-h2',
          textLinks: '.rb-account-card p a, .rb-errsum a',
          hintLinks: '.rb-account-card p.rb-hint a',
        },
        prepare: async (page, lang) => {
          await quickResetPassword(page, lang);
          await box(page).fill('Abcdefgh1');
          await mainButton(page, textsOf(lang)['account.reset.submit']).click();
          await expect(page.locator('#password-error')).toBeVisible();
          await expectRule(page, false, lang);
          await focusTop(page);
        },
      },
      'reset password error',
    );
  });

  for (const state of ['not met', 'met', 'error'] as const) {
    test(`TC-R1-97-86 LOOK(sign-up step 3), rule ${state}`, async ({ context }) => {
      test.setTimeout(300_000);
      await answerRegistration(context);
      await expectLook(
        context,
        {
          origin: ORIGIN,
          path: (lang) => (lang === 'bn' ? '/bn/sign-up' : '/sign-up'),
          // The card has no navy or orange ground.
          inverse: ':not(*)',
          bordered: '.rb-account-card',
          known: {
            lowLines: '#sign-up-step',
            textLinks: '.rb-account-card p a, .rb-errsum a',
            rings: '.rb-step-mark',
          },
          prepare: async (page, lang) => {
            await quickStep3(page, lang);
            if (state === 'met') await box(page).fill('Abcdefgh12');
            if (state === 'error') {
              await box(page).fill('Abcdefgh1');
              await mainButton(page, textsOf(lang)['account.signUp.create']).click();
              await expect(page.locator('#password-error')).toBeVisible();
            }
            await expectRule(page, state === 'met', lang);
            await focusTop(page);
          },
        },
        `step 3 ${state}`,
      );
    });
  }
});
