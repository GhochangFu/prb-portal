// The read view of the profile in layout A (R1-78, revamp §6.5): the summary strip, the section
// list at the left, the compact cards with 2 columns of values, the Aadhaar row, the contact card
// with its 2 links, the D5 notices and the saved text in the card head (TC-R1-78-01, -02, -05,
// -07 (read), -09 to -12). The test data is synthetic.
import { t, type Lang } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import bnAccount from '../../../i18n/account.bn.json' with { type: 'json' };
import { V1024, V1280, V375, V767, V768 } from '../../helpers';
import { expect, test } from '../fixtures';
import { chooseResidenceState, rowValue } from '../page-helpers';
import { ORIGIN } from '../world';
import {
  boxOf,
  columnsOf,
  contentBoxOf,
  cutTexts,
  emptyA2,
  fullA1,
  inFirstScreen,
  langPath,
  loaded,
  oldA1,
} from './world-a';

const SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'] as const;
const TITLES = ['Personal details', 'Contact details', 'Address', 'Education', 'Language'];
const LANGS: readonly Lang[] = ['en', 'bn'];

function near(actual: number, expected: number, label: string, tolerance = 0.5): void {
  expect(
    Math.abs(actual - expected),
    `${label}: ${String(actual)} / ${String(expected)}`,
  ).toBeLessThanOrEqual(tolerance);
}

function card(page: Page, id: string): Locator {
  return page.locator(`#${id}`);
}

function sectionNav(page: Page): Locator {
  return page.locator('main nav.rb-secnav');
}

async function scrollWidth(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

async function openProfile(page: Page, path = '/profile'): Promise<void> {
  await page.goto(path);
  await loaded(page);
}

/** The edit links of the 4 editable cards. */
function editLinks(page: Page, lang: Lang): Locator {
  return page.locator('main .rb-profile-sec-head a').filter({ hasText: t(lang, 'profile.edit') });
}

test.describe('the read view of the profile in layout A', () => {
  test('TC-R1-78-01 read view in layout A at 1280 px', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await openProfile(page);

    await expect(page.getByRole('banner')).toHaveCount(1);
    near((await boxOf(page.locator('.rb-bar'))).height, 94, 'bar height');
    await expect(page.locator('.rb-wave')).toHaveCount(0);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1, name: 'Your profile' })).toBeVisible();
    await expect(page.getByText(t('en', 'profile.intro'), { exact: true })).toBeVisible();

    const lead = await boxOf(page.locator('.rb-pagehead-lead'));
    const strip = await boxOf(page.locator('.rb-profile-card'));
    const layout = await boxOf(page.locator('.rb-profile-layout'));
    expect(strip.top).toBeGreaterThanOrEqual(lead.bottom - 0.5);
    expect(layout.top).toBeGreaterThanOrEqual(strip.bottom - 0.5);

    const nav = page.getByRole('navigation', { name: 'Profile sections' });
    const navBox = await boxOf(nav);
    const content = await contentBoxOf(page.locator('main'));
    near(navBox.left, content.left, 'nav left');
    expect(navBox.width).toBeLessThanOrEqual(240);

    let previous: Awaited<ReturnType<typeof boxOf>> | undefined;
    for (const [index, id] of SECTIONS.entries()) {
      const area = card(page, id);
      await expect(area.locator('xpath=self::section'), id).toHaveCount(1);
      await expect(area.locator('h2'), id).toHaveText(TITLES[index] ?? '');
      expect(await area.evaluate((element) => element.matches('.rb-portal .rb-compact')), id).toBe(
        true,
      );
      const box = await boxOf(area);
      expect(box.left, id).toBeGreaterThan(navBox.right);
      if (previous !== undefined) {
        expect(box.top, id).toBeGreaterThan(previous.top);
        near(box.left, previous.left, `${id} left`, 1);
        near(box.width, previous.width, `${id} width`, 1);
      }
      previous = box;
    }
    await expect(page.locator('main')).not.toContainText('Eligibility check');
    await expect(page.locator('main .rb-workspace-side')).toHaveCount(0);
    expect(await scrollWidth(page)).toBe(1280);
  });

  test('TC-R1-78-02 read view at 375 px', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V375);
    for (const lang of LANGS) {
      await openProfile(page, langPath('/profile', lang));
      const content = await contentBoxOf(page.locator('main'));
      near(content.width, 343, `${lang} content width`, 1);
      const parts = [page.locator('.rb-profile-card'), sectionNav(page)];
      for (const id of SECTIONS) parts.push(card(page, id));
      for (const part of parts) near((await boxOf(part)).width, content.width, lang, 1);

      const nav = sectionNav(page);
      expect((await boxOf(nav)).bottom).toBeLessThanOrEqual(
        (await boxOf(card(page, 'personal'))).top + 0.5,
      );
      await expect(nav.getByRole('link')).toHaveCount(5);
      await expect(nav.locator('select')).toHaveCount(0);

      for (const id of SECTIONS) {
        const cardBox = await boxOf(card(page, id));
        const rows = card(page, id).locator('.rb-review-row');
        const tops: number[] = [];
        for (const row of await rows.all()) {
          const box = await boxOf(row);
          for (const top of tops) expect(Math.abs(box.top - top), id).toBeGreaterThan(0.5);
          tops.push(box.top);
          expect(box.left, id).toBeGreaterThanOrEqual(cardBox.left - 0.5);
          expect(box.right, id).toBeLessThanOrEqual(cardBox.right + 0.5);
          expect(box.bottom, id).toBeLessThanOrEqual(cardBox.bottom + 0.5);
        }
      }
      const targets = [
        ...(await nav.getByRole('link').all()),
        ...(await editLinks(page, lang).all()),
      ];
      expect(targets).toHaveLength(9);
      for (const target of targets) {
        const box = await boxOf(target);
        const name = await target.textContent();
        expect(box.width, `${lang} ${name ?? ''} width`).toBeGreaterThanOrEqual(44 - 0.5);
        expect(box.height, `${lang} ${name ?? ''} height`).toBeGreaterThanOrEqual(44 - 0.5);
      }
      expect(await scrollWidth(page)).toBe(375);
      expect(
        await cutTexts(page, 'h1, h2, dt, dd, .rb-profile-name, .rb-id, nav a, .rb-btn'),
        lang,
      ).toEqual([]);
    }
  });

  test('TC-R1-78-05 TC-R1-97-76 the values are in 2 columns from 768 px and in 3 from 1200 px', async ({
    page,
    world,
  }) => {
    await fullA1(page, world);
    for (const viewport of [V1280, V1024, V768]) {
      const label = String(viewport.width);
      await page.setViewportSize(viewport);
      await openProfile(page);
      const personal = card(page, 'personal');
      const row = (name: string) =>
        personal
          .locator('.rb-review-row')
          .filter({ has: page.locator('dt').getByText(name, { exact: true }) });
      const name = await boxOf(row("Candidate's name"));
      const birth = await boxOf(row('Date of birth'));
      const father = await boxOf(row("Father's name"));
      const mother = await boxOf(row("Mother's name"));
      near(birth.top, name.top, `${label} name and birth`, 1);
      expect(birth.left, label).toBeGreaterThan(name.left);
      // R1-97 (owner answer Q12 a): the third value starts row 2 below 1200 px, and is in row 1
      // from 1200 px.
      const wide = viewport.width >= 1200;
      expect(await columnsOf(personal.locator('dl')), label).toBe(wide ? 3 : 2);
      if (wide) {
        near(father.top, name.top, `${label} name and father`, 1);
        expect(father.left, label).toBeGreaterThan(birth.left);
      }
      const second = wide ? mother : father;
      expect(second.top, label).toBeGreaterThanOrEqual(name.bottom - 0.5);
      near(second.left, name.left, `${label} row 2 left`, 1);

      const rows = await personal.locator('.rb-review-row').all();
      const boxes = await Promise.all(rows.map((item) => boxOf(item)));
      for (let index = 0; index + 1 < boxes.length; index += 1) {
        const a = boxes[index];
        const b = boxes[index + 1];
        if (a === undefined || b === undefined) continue;
        const right = Math.abs(b.top - a.top) <= 1 && b.left > a.right - 0.5;
        const under = b.top >= a.bottom - 0.5 && Math.abs(b.left - name.left) <= 1;
        expect(right || under, `${label} row ${String(index + 1)}`).toBe(true);
      }
      for (const item of rows) {
        const dt = await boxOf(item.locator('dt'));
        const dd = await boxOf(item.locator('dd'));
        expect(dt.bottom, label).toBeLessThanOrEqual(dd.top + 0.5);
        near(dt.left, dd.left, `${label} dt and dd left`);
      }
      const addressRows = card(page, 'address').locator('.rb-review-row');
      near(
        (await boxOf(addressRows.nth(0))).top,
        (await boxOf(addressRows.nth(1))).top,
        `${label} address rows`,
        1,
      );
      expect(await cutTexts(page, 'dt, dd'), label).toEqual([]);
      for (const item of await addressRows.all()) {
        expect((await boxOf(item.locator('dd'))).right).toBeLessThanOrEqual(
          (await boxOf(item)).right + 0.5,
        );
      }
    }
    await page.setViewportSize(V767);
    await openProfile(page);
    for (const id of SECTIONS) {
      expect(await columnsOf(card(page, id).locator('dl')), id).toBe(1);
    }
    expect(await cutTexts(page, 'dt, dd')).toEqual([]);
  });

  test('TC-R1-78-07 (read) no large empty space on a desktop', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await openProfile(page);
    const firstScreen = [
      page.locator('.rb-profile-card'),
      sectionNav(page),
      card(page, 'personal').locator('h2'),
    ];
    for (let index = 0; index < 4; index += 1) {
      firstScreen.push(card(page, 'personal').locator('.rb-review-row').nth(index));
    }
    for (const [index, part] of firstScreen.entries()) {
      expect(await inFirstScreen(page, part), `part ${String(index)}`).toBe(true);
    }
    for (let index = 0; index + 1 < SECTIONS.length; index += 1) {
      const a = await boxOf(card(page, SECTIONS[index] ?? ''));
      const b = await boxOf(card(page, SECTIONS[index + 1] ?? ''));
      expect(b.top - a.bottom, SECTIONS[index + 1]).toBeLessThanOrEqual(16);
    }
    for (const id of SECTIONS) {
      const space = await card(page, id).evaluate((element) => {
        const foot = element.querySelector('.rb-profile-sec-foot');
        const rows = element.querySelectorAll('.rb-review-row');
        const last = foot ?? rows[rows.length - 1];
        const part = foot ?? element.querySelector('dl');
        if (last === undefined || part === null) throw new Error('no rows');
        return (
          element.getBoundingClientRect().bottom -
          last.getBoundingClientRect().bottom -
          parseFloat(getComputedStyle(part).paddingBottom)
        );
      });
      expect(space, id).toBeLessThanOrEqual(24);
    }
  });

  test('TC-R1-78-09 the Aadhaar row and its actions', async ({ page, world }) => {
    const label = 'Aadhaar number (optional)';
    const change = `Change ${label}`;
    const remove = `Remove ${label}`;
    for (const viewport of [V1280, V375]) {
      const at = String(viewport.width);
      // (a) FULL with AA1.
      await world.reset();
      await fullA1(page, world);
      await page.setViewportSize(viewport);
      await openProfile(page);
      const value = rowValue(page, 'personal', label);
      await expect(value, at).toContainText('XXXX XXXX 2346');
      const html = await page.content();
      for (const [index, secret] of (await world.secretTexts()).entries()) {
        expect(html.includes(secret), `${at} secret ${String(index)}`).toBe(false);
      }
      await expect(value.getByRole('link', { name: change, exact: true })).toHaveCount(1);
      await expect(value.getByRole('link', { name: remove, exact: true })).toHaveCount(1);
      if (viewport === V375) {
        for (const link of await value.getByRole('link').all()) {
          const box = await boxOf(link);
          expect(box.width, `${at} action width`).toBeGreaterThanOrEqual(44 - 0.5);
          expect(box.height, `${at} action height`).toBeGreaterThanOrEqual(44 - 0.5);
        }
        expect(await cutTexts(page, '#personal dd a')).toEqual([]);
      }
      await value.getByRole('link', { name: change, exact: true }).click();
      await expect(page).toHaveURL(/\?edit=aadhaar#personal$/);
      await page.goBack();
      await loaded(page);
      await rowValue(page, 'personal', label)
        .getByRole('link', { name: remove, exact: true })
        .click();
      await expect(page).toHaveURL(/\?edit=aadhaar&remove=1#personal$/);

      // (b) OLD with no Aadhaar number.
      await world.reset();
      await oldA1(page, world);
      await openProfile(page);
      const old = rowValue(page, 'personal', label);
      await expect(old, at).toContainText('Not given');
      await expect(old.getByRole('link', { name: change, exact: true })).toHaveCount(1);
      await expect(old.getByRole('link', { name: /^Remove/ })).toHaveCount(0);

      // (c) FULL with a stored number that does not decrypt.
      await world.reset();
      const account = await fullA1(page, world);
      await world.badAadhaar(account.id, 'bit');
      await openProfile(page);
      const bad = rowValue(page, 'personal', label);
      await expect(bad, at).toContainText('We cannot read your Aadhaar number. Enter it again.');
      await expect(
        bad.getByRole('link', { name: `Enter it again ${label}`, exact: true }),
      ).toHaveCount(1);
      await expect(bad.getByRole('link', { name: remove, exact: true })).toHaveCount(1);
      if (viewport === V375) {
        for (const link of await bad.getByRole('link').all()) {
          const box = await boxOf(link);
          expect(box.width, `${at} action width`).toBeGreaterThanOrEqual(44 - 0.5);
          expect(box.height, `${at} action height`).toBeGreaterThanOrEqual(44 - 0.5);
        }
        expect(await cutTexts(page, '#personal dd a')).toEqual([]);
      }
    }
  });

  test('TC-R1-78-10 the contact card with the help texts and the 2 links', async ({
    page,
    world,
  }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    const texts = {
      en: {
        mobile: 'For SMS alerts',
        email: 'For e-mail alerts',
        changeMobile: 'Change mobile number',
        changeEmail: 'Change email ID',
      },
      bn: {
        mobile: t('bn', 'profile.help.mobile'),
        email: t('bn', 'profile.help.email'),
        changeMobile: bnAccount['account.contact.changeMobile'],
        changeEmail: bnAccount['account.contact.changeEmail'],
      },
    } as const;
    for (const lang of LANGS) {
      const text = texts[lang];
      await openProfile(page, langPath('/profile', lang));
      const contact = card(page, 'contact');
      await expect(rowValue(page, 'contact', t(lang, 'profile.field.mobile'))).toHaveText(
        `+91 98765 00001 ${text.mobile}`,
      );
      await expect(rowValue(page, 'contact', t(lang, 'profile.field.email'))).toHaveText(
        `ananya@example.test ${text.email}`,
      );
      await expect(contact.getByRole('link')).toHaveText([text.changeMobile, text.changeEmail]);
      await expect(contact.locator('.rb-profile-sec-foot').getByRole('link')).toHaveCount(2);
      await expect(contact.getByRole('link', { name: /^Edit/ })).toHaveCount(0);

      await contact.getByRole('link', { name: text.changeMobile, exact: true }).click();
      await expect(page).toHaveURL(`${ORIGIN}${langPath('/account/change-mobile', lang)}`);
      await page.goBack();
      await loaded(page);
      await card(page, 'contact')
        .getByRole('link', { name: text.changeEmail, exact: true })
        .click();
      await expect(page).toHaveURL(`${ORIGIN}${langPath('/account/change-email', lang)}`);
    }
  });

  test('TC-R1-78-11 the D5 notices in layout A', async ({ page, world }) => {
    await oldA1(page, world);
    const links = [
      { text: t('en', 'profile.pending.personal'), name: 'Edit personal details', id: 'personal' },
      { text: t('en', 'profile.pending.education'), name: 'Edit education', id: 'education' },
    ];
    for (const viewport of [V1280, V375]) {
      const at = String(viewport.width);
      await page.setViewportSize(viewport);
      await openProfile(page);
      const notices = page.locator('main .rb-notice-warning');
      await expect(notices).toHaveCount(2);
      const mainBox = await boxOf(page.locator('.rb-profile-main'));
      const personalTop = (await boxOf(card(page, 'personal'))).top;
      for (const [index, link] of links.entries()) {
        const notice = notices.nth(index);
        await expect(notice).toContainText(link.text);
        expect(
          await notice.evaluate((element) => element.parentElement?.matches('.rb-profile-main')),
          at,
        ).toBe(true);
        const box = await boxOf(notice);
        expect(box.bottom, at).toBeLessThanOrEqual(personalTop + 0.5);
        near(box.width, mainBox.width, `${at} notice width`, 1);
        const anchor = notice.getByRole('link', { name: link.name, exact: true });
        await expect(anchor).toHaveAttribute('href', `?edit=${link.id}#${link.id}`);
      }
      const nav = page.getByRole('navigation', { name: 'Profile sections' });
      for (const name of ['Personal details', 'Education']) {
        const item = nav.getByRole('link', { name, exact: true });
        await expect(item, name).toHaveCount(1);
        await expect(item.locator('svg'), name).toHaveCount(0);
        await expect(item, name).not.toContainText('(Complete)');
      }
      for (const name of ['Contact details', 'Address', 'Language']) {
        const item = nav.getByRole('link', { name: `${name} (Complete)`, exact: true });
        await expect(item.locator('svg'), name).toHaveCount(1);
      }
      await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('3 of 5 sections complete');
      await expect(page.locator('.rb-profile-card')).toContainText(
        'You can apply to open advertisements.',
      );
      if (viewport === V375) {
        expect(await cutTexts(page, '.rb-notice p, .rb-notice a')).toEqual([]);
      }
    }
    for (const link of links) {
      await openProfile(page);
      await page.getByRole('link', { name: link.name, exact: true }).first().click();
      await expect(page).toHaveURL(new RegExp(`\\?edit=${link.id}#${link.id}$`));
      await expect(card(page, link.id).locator('form')).toBeVisible();
    }
  });

  test('TC-R1-78-12 1 saved text, small, in the card head', async ({ page, world }) => {
    await emptyA2(page, world);
    await page.setViewportSize(V1280);
    await openProfile(page, '/profile?edit=personal');
    // R1-93 (owner answer Q7 b): the state of permanent residence comes first.
    await chooseResidenceState(page);
    await page.locator('#fatherName').fill('Abdul Karim');
    await page.locator('#motherName').fill('রহিমা বিবি');
    await page.locator('#gender').selectOption({ label: 'Male' });
    await page.locator('#category').selectOption({ label: 'Unreserved (UR)' });
    await page.locator('#maritalStatus').selectOption({ label: 'Unmarried' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(`${ORIGIN}/profile?saved=personal#personal`);
    const status = page.getByRole('status');
    await expect(status).toHaveCount(1);
    await expect(status).toHaveText('Personal details saved.');
    expect(
      await status.evaluate(
        (element) => element.closest('#personal .rb-profile-sec-head') !== null,
      ),
    ).toBe(true);
    const h2 = await boxOf(card(page, 'personal').locator('h2'));
    expect((await boxOf(status)).left).toBeGreaterThanOrEqual(h2.right - 0.5);
    expect(await status.evaluate((element) => getComputedStyle(element).fontSize)).toBe('11.5px');
    await expect(page.locator('main .rb-notice-success')).toHaveCount(0);
    await expect(page.getByText('Personal details saved.', { exact: true })).toHaveCount(1);

    await openProfile(page);
    await expect(page.getByText('Personal details saved.', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveCount(0);

    await world.reset();
    await fullA1(page, world);
    const direct = [
      { saved: 'address', anchor: 'address', text: 'Address saved.' },
      { saved: 'education', anchor: 'education', text: 'Education saved.' },
      { saved: 'languages', anchor: 'languages', text: 'Language saved.' },
      { saved: 'aadhaar', anchor: 'personal', text: 'Aadhaar number saved.' },
      { saved: 'aadhaarRemoved', anchor: 'personal', text: 'Aadhaar number removed.' },
    ];
    for (const item of direct) {
      await openProfile(page, `/profile?saved=${item.saved}#${item.anchor}`);
      const one = page.getByRole('status');
      await expect(one, item.saved).toHaveCount(1);
      await expect(one, item.saved).toHaveText(item.text);
      expect(
        await one.evaluate(
          (element, anchor) => element.closest(`#${anchor} .rb-profile-sec-head`) !== null,
          item.anchor,
        ),
        item.saved,
      ).toBe(true);
    }
    await openProfile(page, '/profile?saved=constructor');
    await expect(page.locator('main')).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
  });
});
