// The live password rule of step 3 of the sign-up (R1-97, package D): the line "At least 10
// characters" below the password box changes with each key, with no request. The check at the submit
// and the check of the server do not change.
import type { Locator, Page, Request } from '@playwright/test';
import bn from '../../i18n/account.bn.json' with { type: 'json' };
import en from '../../i18n/account.en.json' with { type: 'json' };
import { ORIGIN } from '../profile/world';
import { signUpToStep3 } from './flows';
import { expect, N1, test } from './support';

type Lang = 'en' | 'bn';

const LENGTH = { en: 'At least 10 characters', bn: 'অন্তত ১০টি অক্ষর' } as const;

function textsOf(lang: Lang): typeof en {
  return lang === 'bn' ? bn : en;
}

const box = (page: Page): Locator => page.locator('#password');
const line = (page: Page): Locator => page.locator('#password-rule');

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
});
