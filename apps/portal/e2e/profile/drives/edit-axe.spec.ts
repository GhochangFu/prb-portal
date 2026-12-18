// Accessibility of the edit page (R1-22, WCAG 2.1 AA): axe on the edit page before the OTP, with
// the OTP field, with the error of a wrong code, after the save, and with the window closed, in
// the 3 themes, in English and in Bengali, at 1280 px and 390 px. 1 test for each page and theme,
// so each test stays under its time limit. The test data is synthetic.
import { t } from '@prb/ui';
import type { Page } from '@playwright/test';
import { THEMES, V1280, V390, axeViolations, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import {
  DE,
  DE2,
  E1,
  E_AFTER,
  E_MID,
  editNotice,
  editState,
  expect,
  heading,
  main,
  openEdit,
  otpBoxes,
  plus,
  saveButton,
  sendButton,
  test,
  typeCodes,
  wrongCode,
  type Edit,
} from './edit-world';

type Lang = 'en' | 'bn';
const PAGES = ['BEFORE', 'OTP', 'ERROR', 'SAVED', 'CLOSED'] as const;
type PageName = (typeof PAGES)[number];

/** Waits until no CSS transition or animation of the page runs (axe reads the colours). */
async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** The headings of main, in the order of the page, whose level skips a level. */
async function headingSkips(page: Page): Promise<string[]> {
  return main(page).evaluate((root) => {
    const skips: string[] = [];
    let last = 0;
    for (const item of Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
      const level = Number(item.tagName.slice(1));
      if (level > last + 1) skips.push(`${item.tagName} ${item.textContent}`);
      last = level;
    }
    return skips;
  });
}

function years(page: Page, lang: Lang) {
  return main(page).getByRole('textbox', {
    name: lang === 'en' ? 'Service: years' : 'পরিষেবা: বছর',
    exact: true,
  });
}

/** Opens the edit page in the language and brings it to the state of the page name. */
async function reach(
  page: Page,
  edit: Edit,
  name: PageName,
  lang: Lang,
  round: number,
): Promise<void> {
  const code = name === 'SAVED' ? DE2 : DE;
  // Each send of a round waits for the resend time of the round before.
  if (name !== 'CLOSED') await edit.setClock(plus(E_MID, 61 * round));
  await openEdit(page, lang, code);
  if (name === 'BEFORE') {
    await expect(sendButton(page, lang)).toBeVisible();
    return;
  }
  if (name === 'CLOSED') {
    await expect(sendButton(page, lang)).toHaveCount(0);
    return;
  }
  await years(page, lang).fill(String(5 + round));
  const before = await edit.messageCount();
  await sendButton(page, lang).click();
  await expect(otpBoxes(page)).toHaveCount(6);
  await expect(otpBoxes(page, 'email')).toHaveCount(6);
  if (name === 'OTP') return;
  const value = await edit.codes(E1, before);
  await typeCodes(page, name === 'ERROR' ? { ...value, sms: wrongCode(value.sms) } : value);
  await saveButton(page, lang).click();
  if (name === 'ERROR') {
    await expect(main(page).getByText(t(lang, 'edit.error.otp'), { exact: true })).toBeVisible();
    return;
  }
  await expect(editNotice(page)).toHaveText(t(lang, 'edit.saved'));
}

test.describe('accessibility of the edit page', () => {
  for (const name of PAGES) {
    for (const theme of THEMES) {
      test(`TC-R1-22-82 axe (${name}, ${theme})`, async ({ page, context, edit }) => {
        test.setTimeout(90_000);
        const code = name === 'SAVED' ? DE2 : DE;
        await edit.drive(code);
        await page.setViewportSize(V1280);
        const input = await edit.submitted(page, E1, code);
        if (name === 'CLOSED') await edit.moveTo(page, input, E_AFTER);
        await setDisplayCookies(context, { theme }, ORIGIN);
        for (const [round, lang] of (['en', 'bn'] as const).entries()) {
          await page.setViewportSize(V1280);
          await reach(page, edit, name, lang, round);
          if (name === 'CLOSED') {
            await expect(
              editState(page, new RegExp(t(lang, 'edit.closed').split('{')[0] ?? '')),
            ).toBeVisible();
          }
          for (const viewport of [V1280, V390]) {
            const label = `${name} ${theme} ${lang} ${String(viewport.width)}`;
            await page.setViewportSize(viewport);
            await expect(heading(page, lang), label).toBeVisible();
            if (theme === 'light') {
              await expect(page.locator('html'), label).not.toHaveAttribute('data-theme');
            } else {
              await expect(page.locator('html'), label).toHaveAttribute('data-theme', theme);
            }
            await settled(page);
            expect.soft(await axeViolations(page), label).toStrictEqual([]);
            await expect.soft(page.locator('h1'), label).toHaveCount(1);
            await expect.soft(page.locator('main#main'), label).toHaveCount(1);
            expect.soft(await headingSkips(page), label).toStrictEqual([]);
            if (name === 'OTP' || name === 'ERROR') {
              for (const channel of ['sms', 'email'] as const) {
                const first = otpBoxes(page, channel).first();
                await expect.soft(first, label).toHaveAttribute('autocomplete', 'one-time-code');
                await expect.soft(first, label).toHaveAttribute('inputmode', 'numeric');
              }
            }
          }
        }
      });
    }
  }
});
