// The states of the edit page in the browser (R1-22, design §8.6): a wrong and an expired code,
// a change that is not eligible, the window before, after and not set, the used edit, the page
// with no session, and no candidate value in the browser log. Owner answer Q5 (b) of 2026-12-18:
// the page has an OTP field for the code of the SMS and one for the code of the e-mail. The drive is the synthetic
// t_edit_2024 with the dates of 2020 (planner decision P23). The test data is synthetic.
import { t } from '@prb/ui';
import type { Page, Request } from '@playwright/test';
import { FILES_ORIGIN } from '../proxy';
import { ORIGIN } from '../world';
import {
  DE,
  DN,
  DN_NUMBER,
  E1,
  E2,
  E_AFTER,
  E_BEFORE,
  E_MID,
  EDIT_API,
  MA,
  NUMBER,
  WE,
  editLinkOf,
  editNotice,
  editState,
  expect,
  main,
  openEdit,
  otpBoxes,
  plus,
  saveButton,
  sendButton,
  test,
  typeCodes,
  typeOtp,
  wrongCode,
} from './edit-world';

const CODE_ERROR = 'The code is not correct or has expired. Check the SMS or send a new OTP.';
// R1-153: the refusal names each rule that fails.
const NOT_ELIGIBLE =
  'You cannot save this change. With it, you do not meet the rules of this recruitment. You do not meet: Age on 1 January 2020: 18 to 33 years.';
const USED = 'You have used all your edits.';

function categoryGroup(page: Page): ReturnType<typeof main> {
  return main(page).getByRole('group', { name: 'Category', exact: true });
}

/** The visible text of main holds no status number and no API code. */
async function noTechnicalText(page: Page, label: string): Promise<void> {
  const text = await main(page).innerText();
  expect(text, label).not.toMatch(/\b[45]\d\d\b/);
  expect(text, label).not.toContain('not_eligible');
  expect(text, label).not.toContain('otp_invalid');
}

/** The page has no input with a name and no Send OTP. */
async function readOnly(page: Page, label: string): Promise<void> {
  await expect(main(page).locator('input[name], select[name], textarea[name]'), label).toHaveCount(
    0,
  );
  await expect(sendButton(page), label).toHaveCount(0);
}

// The fixed starts of the texts of edit.left.*, edit.closesOn, edit.closed and edit.notOpen.
const EDIT_TEXT_STARTS = [
  'You can edit your application',
  'The edit window closes on',
  'The edit window closed on',
  'The edit window opens on',
] as const;

test.describe('the states of the edit page', () => {
  test.beforeEach(async ({ edit }) => {
    await edit.drive(DE);
  });

  test('TC-R1-22-76 (a) (b) a wrong and an expired code', async ({ page, edit }) => {
    await edit.submitted(page, E1);
    await openEdit(page);
    const years = main(page).getByRole('textbox', { name: 'Service: years', exact: true });
    await years.fill('5');
    await sendButton(page).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    const codes = await edit.codes(E1);
    const code = codes.sms;

    // (a) A wrong SMS code (with the right e-mail code).
    await typeCodes(page, { sms: wrongCode(code), email: codes.email });
    await saveButton(page).click();
    await expect(main(page).getByText(CODE_ERROR, { exact: true })).toBeVisible();
    await expect(otpBoxes(page).first()).toHaveAttribute('aria-invalid', 'true');
    await expect(otpBoxes(page).first()).toBeFocused();
    await expect(years).toHaveValue('5');
    await expect(sendButton(page)).toBeEnabled();
    await noTechnicalText(page, '(a)');

    // (b) The right code after 600 s (the e-mail field keeps its code).
    await edit.setClock(plus(E_MID, 600));
    await typeOtp(page, code);
    await saveButton(page).click();
    await expect(otpBoxes(page).first()).toBeFocused();
    await expect(main(page).getByText(CODE_ERROR, { exact: true })).toBeVisible();
    await expect(sendButton(page)).toBeEnabled();
    await expect(years).toHaveValue('5');
    expect(await edit.editRows(DE)).toHaveLength(0);
    await noTechnicalText(page, '(b)');
  });

  test('TC-R1-22-76 (c) a change that is not eligible', async ({ page, edit }) => {
    await edit.submitted(page, E2);
    await openEdit(page);
    await expect(
      categoryGroup(page).getByRole('radio', { name: 'OBC', exact: true }),
    ).toBeChecked();
    await categoryGroup(page).getByRole('radio', { name: 'General', exact: true }).check();
    await sendButton(page).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeCodes(page, await edit.codes(E2));
    await saveButton(page).click();
    await expect(editNotice(page)).toBeFocused();
    await expect(editNotice(page)).toHaveText(NOT_ELIGIBLE);
    await noTechnicalText(page, '(c)');
    await page.reload();
    await expect(
      categoryGroup(page).getByRole('radio', { name: 'OBC', exact: true }),
    ).toBeChecked();
    expect(await edit.editRows(DE)).toHaveLength(0);
  });

  test('TC-R1-22-77 (a) (b) the window after and before', async ({ page, edit }) => {
    const input = await edit.submitted(page, E1);
    const cases: [string, string, string][] = [
      ['(a)', E_AFTER, 'The edit window closed on 14 April 2020, 11:59 pm.'],
      ['(b)', E_BEFORE, 'The edit window opens on 8 April 2020, 12:00 am.'],
    ];
    for (const [label, clock, text] of cases) {
      await edit.moveTo(page, input, clock);
      await openEdit(page);
      await expect(editState(page, text), label).toBeVisible();
      await readOnly(page, label);
      await edit.copy();
      await page.goto(MA);
      await expect(main(page).locator('article'), label).toHaveCount(1);
      await expect(editLinkOf(page), label).toHaveCount(0);
    }
  });

  test('TC-R1-22-77 (c) a drive with no edit window', async ({ page, edit }) => {
    await edit.drive(DN);
    await edit.submitted(page, E1, DN);
    await openEdit(page, 'en', DN, false);
    await expect(main(page)).toContainText(DN_NUMBER);
    const text = await main(page).innerText();
    for (const start of EDIT_TEXT_STARTS) expect(text, start).not.toContain(start);
    await readOnly(page, '(c)');
    await edit.copy();
    await page.goto(MA);
    await expect(main(page).locator('article')).toHaveCount(1);
    await expect(editLinkOf(page)).toHaveCount(0);
  });

  test('TC-R1-22-77 (d) after the 1 edit', async ({ page, edit }) => {
    await edit.submitted(page, E1);
    await edit.editByRequest(page, E1, { service_years: 5 });
    await openEdit(page);
    await expect(editState(page, USED)).toBeVisible();
    await readOnly(page, '(d)');
    await edit.copy();
    await page.goto(MA);
    // The 1 edit is used: no edit link (R1-84).
    await expect(main(page).locator('article')).toHaveCount(1);
    await expect(editLinkOf(page)).toHaveCount(0);
  });

  test('TC-R1-22-84 no session: the log-in page', async ({ page, browser, edit }) => {
    await edit.submitted(page, E1);
    const other = await browser.newContext({ baseURL: ORIGIN });
    try {
      const answer = await other.request.get(WE(DE), { maxRedirects: 0 });
      expect(answer.status()).toBeGreaterThanOrEqual(300);
      expect(answer.status()).toBeLessThan(400);
      const location = answer.headers().location ?? '';
      expect(location).toMatch(/^(https?:\/\/[^/]+)?\/log-in\?/);
      expect(location).toContain('returnTo=');
      const body = await answer.text();
      for (const word of [NUMBER, 'RITWIK', 'Kolkata Police']) {
        expect(body, word).not.toContain(word);
      }
    } finally {
      await other.close();
    }
  });

  test('TC-R1-22-85 no candidate value in the browser log', async ({ page, edit }) => {
    test.setTimeout(150_000);
    const logs: string[] = [];
    const urls: string[] = [];
    const tokens: string[] = [];
    page.on('console', (message) => logs.push(message.text()));
    page.on('pageerror', (error) => logs.push(`${error.name} ${error.message}`));
    page.on('request', (request: Request) => urls.push(request.url()));
    page.on('response', (response) => {
      if (new URL(response.url()).pathname.endsWith('/edit/otp/verify') && response.ok()) {
        void response
          .json()
          .then((body: { verificationToken?: string }) => {
            if (typeof body.verificationToken === 'string') tokens.push(body.verificationToken);
          })
          .catch(() => undefined);
      }
    });
    const codes: string[] = [];

    // The flow of TC-R1-22-74 for E1.
    await edit.submitted(page, E1);
    await edit.copy();
    await page.goto(MA);
    await expect(editLinkOf(page)).toBeVisible();
    await openEdit(page);
    const years = main(page).getByRole('textbox', { name: 'Service: years', exact: true });
    await years.fill('5');
    await sendButton(page).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    const first = await edit.codes(E1);
    const code1 = first.sms;
    codes.push(code1, first.email);
    // A wrong code first (TC-R1-22-76 (a)), then the right code.
    await typeCodes(page, { sms: wrongCode(code1), email: first.email });
    await saveButton(page).click();
    await expect(main(page).getByText(CODE_ERROR, { exact: true })).toBeVisible();
    await typeOtp(page, code1);
    await saveButton(page).click();
    await expect(editNotice(page)).toHaveText(t('en', 'edit.saved'));

    // The flow of TC-R1-22-76 (c) for E2.
    await edit.submitted(page, E2);
    await openEdit(page);
    await main(page)
      .getByRole('group', { name: 'Category', exact: true })
      .getByRole('radio', { name: 'General', exact: true })
      .check();
    await sendButton(page).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    const second = await edit.codes(E2);
    codes.push(second.sms, second.email);
    await typeCodes(page, second);
    await saveButton(page).click();
    await expect(editNotice(page)).toHaveText(NOT_ELIGIBLE);

    // 2 tokens for each verified pair of codes (the SMS and the e-mail).
    expect(tokens.length).toBeGreaterThanOrEqual(2);
    const words = [
      'RITWIK',
      'MOUMITA',
      '20 February 1996',
      '1996-02-20',
      E1.mobile,
      E2.mobile,
      E1.email,
      E2.email,
      'Kolkata Police',
      ...codes,
      ...tokens,
    ];
    for (const word of words) {
      expect(
        logs.filter((text) => text.includes(word)),
        'a log message holds a candidate value, a code or a token',
      ).toEqual([]);
      expect(
        urls.filter((url) => url.includes(word)),
        'a URL holds a candidate value, a code or a token',
      ).toEqual([]);
    }
    const origins = new Set([ORIGIN, FILES_ORIGIN]);
    expect(
      urls.filter((url) => url.startsWith('http') && !origins.has(new URL(url).origin)),
    ).toEqual([]);
    // The API origin is the origin of the portal (1 origin, the proxy of the e2e world).
    expect(urls.some((url) => new URL(url).pathname === EDIT_API(DE))).toBe(true);
  });
});
