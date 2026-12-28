// The text sizes, the narrow widths, the Bengali page, the long names, and W7 and W8 of the
// profile in layout A (R1-78, revamp §6.3, §7): TC-R1-78-43, -44, -46, -47, -57. The test data is
// synthetic.
import { t, type Lang, type MessageKey } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { setDisplayCookies, V1024, V1280, V320, V375, V768 } from '../../helpers';
import { expect, test } from '../fixtures';
import { codePoints } from '../legacy-texts';
import { chooseResidenceState, rowValue } from '../page-helpers';
import { ORIGIN } from '../world';
import {
  FORMS,
  boxOf,
  bottomOf,
  columnsOf,
  contentBoxOf,
  cutTexts,
  emptyA2,
  fullA1,
  inFirstScreen,
  langPath,
  loaded,
  openMenu,
} from './world-a';

const LANGS: readonly Lang[] = ['en', 'bn'];
const CUT = 'h1, h2, h3, label, legend, dt, dd, .rb-hint, .rb-btn, nav a, .rb-profile-note, .rb-id';
const PERSONAL_PUT = '/candidate/v1/profile/personal';

function near(actual: number, expected: number, label: string, tolerance = 0.5): void {
  expect
    .soft(Math.abs(actual - expected), `${label}: ${String(actual)} / ${String(expected)}`)
    .toBeLessThanOrEqual(tolerance);
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
  await expect(page.locator('h1')).toBeVisible();
}

function saveButton(page: Page, lang: Lang): Locator {
  return page.locator('main').getByRole('button', { name: t(lang, 'profile.save'), exact: true });
}

function grid(page: Page, id: string): Locator {
  return page.locator('.rb-fieldgrid', { has: page.locator(`#${id}`) });
}

async function scrollWidth(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

/** Opens the form; the personal form with Married and Others, the address form with No (option). */
async function openForm(
  page: Page,
  lang: Lang,
  query: string,
  options: { addressNo?: boolean } = {},
): Promise<void> {
  await open(page, langPath(`/profile${query}`, lang));
  if (query === '?edit=personal') {
    await page.locator('#maritalStatus').selectOption('married');
    await page.locator('#religion').selectOption('other');
    await expect(page.locator('#husbandName')).toBeVisible();
    await expect(page.locator('#religionOther')).toBeVisible();
  }
  if (query === '?edit=address') {
    await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
    if (options.addressNo === true) {
      await page.locator('input[name="communicationSame"][value="no"]').check();
      await expect(page.locator('#communication-line')).toBeVisible();
    }
  }
}

/** The pairs of boxes of the selector in main form that overlap (more than 0.5 px each way). */
async function overlaps(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const found: string[] = [];
    for (const form of Array.from(document.querySelectorAll('main form'))) {
      const items = Array.from(form.querySelectorAll<HTMLElement>(sel)).filter(
        (e) => e.getClientRects().length > 0,
      );
      const boxes = items.map((e) => e.getBoundingClientRect());
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (a === undefined || b === undefined) continue;
          const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (x > 0.5 && y > 0.5) {
            found.push(
              `${items[i]?.id || (items[i]?.textContent ?? '')} / ${items[j]?.id || (items[j]?.textContent ?? '')}`,
            );
          }
        }
      }
    }
    return found;
  }, selector);
}

/** The reflow, the width, the cut texts and the overlaps of 1 page at the width. */
async function fits(page: Page, width: number, label: string, cut = CUT): Promise<void> {
  expect.soft(await page.evaluate(findReflowProblems, width), `${label} reflow`).toEqual([]);
  expect.soft(await scrollWidth(page), `${label} scrollWidth`).toBe(width);
  expect.soft(await cutTexts(page, cut), `${label} cut`).toEqual([]);
  expect
    .soft(await overlaps(page, 'input:not([type="hidden"]), select'), `${label} overlap`)
    .toEqual([]);
}

test.describe('the text sizes, the phone and the Bengali page of the profile in layout A', () => {
  test('TC-R1-78-43 A+ does not cut a label', async ({ page, context, world }) => {
    test.setTimeout(300_000);
    await fullA1(page, world);
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    for (const lang of LANGS) {
      for (const viewport of [V1280, V1024, V768]) {
        await page.setViewportSize(viewport);
        const w = viewport.width;
        await open(page, langPath('/profile', lang));
        await fits(page, w, `${lang} ${String(w)} /profile`);
        for (const form of FORMS) {
          const label = `${lang} ${String(w)} ${form.query}`;
          await openForm(page, lang, form.query);
          await fits(page, w, label);
          if (form.query === '?edit=personal') {
            const columns = await columnsOf(grid(page, 'fatherName'));
            expect.soft(columns, `${label} columns`).toBeLessThanOrEqual(w === 1280 ? 3 : 2);
            if (w === 1280) {
              near((await boxOf(page.locator('#fatherName'))).height, 45.6, `${label} input`);
            }
          }
        }
      }
    }
  });

  test('TC-R1-78-44 320 px with A+', async ({ page, context, world }) => {
    test.setTimeout(300_000);
    await fullA1(page, world);
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    await page.setViewportSize(V320);
    for (const lang of LANGS) {
      const label = `${lang} /profile`;
      await open(page, langPath('/profile', lang));
      await fits(page, 320, `${label} closed`);
      const main = await contentBoxOf(page.locator('main'));
      const strip = page.locator('main .rb-profile-card');
      for (const [name, locator] of [
        ['strip', strip],
        ['nav', page.locator('main nav.rb-secnav')],
        ...['personal', 'contact', 'address', 'education', 'languages'].map(
          (id) => [id, page.locator(`#${id}`)] as const,
        ),
      ] as const) {
        const box = await boxOf(locator);
        near(box.left, main.left, `${label} ${name} left`, 1);
        near(box.width, main.width, `${label} ${name} width`, 1);
      }
      expect
        .soft((await boxOf(strip.locator('.rb-id'))).right, `${label} .rb-id right`)
        .toBeLessThanOrEqual((await boxOf(strip)).right + 0.5);
      await openMenu(page, t(lang, 'shell.menu'));
      expect.soft(await page.evaluate(findReflowProblems, 320), `${label} open`).toEqual([]);
      expect.soft(await scrollWidth(page), `${label} open scrollWidth`).toBe(320);

      for (const form of FORMS) {
        const at = `${lang} ${form.query}`;
        await openForm(page, lang, form.query, { addressNo: true });
        await fits(page, 320, at);
        const heights = await page.evaluate(() =>
          Array.from(
            document.querySelectorAll<HTMLInputElement>(
              'main input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])',
            ),
          )
            .filter((input) => input.getClientRects().length > 0)
            .map((input) => ({ id: input.id, height: input.getBoundingClientRect().height })),
        );
        // The languages form has only radios; the remove question has no input.
        if (!['?edit=languages', '?edit=aadhaar&remove=1'].includes(form.query)) {
          expect.soft(heights.length, `${at} inputs`).toBeGreaterThan(0);
        }
        for (const input of heights) near(input.height, 52.8, `${at} #${input.id} height`);
        if (form.query === '?edit=personal') {
          await saveButton(page, lang).click();
          await expect(page.locator('main [role="alert"]')).toBeFocused();
          expect
            .soft(await cutTexts(page, `${CUT}, .rb-error-msg`), `${at} errors cut`)
            .toEqual([]);
          expect.soft(await page.evaluate(findReflowProblems, 320), `${at} errors`).toEqual([]);
        }
      }
    }
  });

  test('TC-R1-78-46 the Bengali page', async ({ page, context, world }) => {
    test.setTimeout(300_000);
    const HUSBAND = 'রাহুল দাস'.normalize('NFC');
    const MOTHER = 'রহিমা বিবি'.normalize('NFC');
    const OTHER = 'সারনা'.normalize('NFC');
    await fullA1(page, world, { husbandName: HUSBAND, religion: 'other', religionOther: OTHER });
    await page.setViewportSize(V1280);
    await open(page, '/bn/profile?edit=personal');
    await page.locator('#motherName').fill(MOTHER);
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === PERSONAL_PUT,
    );
    await saveButton(page, 'bn').click();
    expect((await answer).status()).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}/bn/profile?saved=personal#personal`);

    const bn = (key: MessageKey): string => t('bn', key);
    const DT: Readonly<Record<string, readonly MessageKey[]>> = {
      personal: [
        'profile.field.name',
        'profile.field.dateOfBirth',
        'profile.field.fatherName',
        'profile.field.motherName',
        'profile.field.gender',
        // R1-93: the locked state of permanent residence.
        'profile.field.permanentState',
        'frame.category',
        // R1-142: the OBC community of the category OBC.
        'profile.field.obcCommunity',
        'profile.field.maritalStatus',
        'profile.field.husbandName',
        'profile.field.religion',
        'profile.field.aadhaar',
      ],
      contact: ['profile.field.mobile', 'profile.field.email'],
      address: ['profile.field.permanentAddress', 'profile.field.communicationAddress'],
      education: ['profile.education.level.madhyamik', 'profile.education.level.higher_secondary'],
      languages: ['profile.language.bengali', 'profile.language.nepali'],
    };
    const PERSONAL_LABELS: readonly [string, MessageKey][] = [
      ['fatherName', 'profile.field.fatherName'],
      ['motherName', 'profile.field.motherName'],
      ['gender', 'profile.field.gender'],
      ['category', 'frame.category'],
      ['obcCommunity', 'profile.field.obcCommunity'],
      ['maritalStatus', 'profile.field.maritalStatus'],
      ['husbandName', 'profile.field.husbandName'],
      ['religion', 'profile.field.religion'],
      ['religionOther', 'profile.field.religionOther'],
    ];
    const ADDRESS_LABELS: readonly [string, MessageKey][] = [
      ['permanent-line', 'profile.field.line'],
      // R1-93: the locked state is a read-only value (no label element, no confirmation select).
      ['permanent-districtCode', 'profile.field.district'],
      ['permanent-policeStationCode', 'profile.field.policeStation'],
      ['permanent-postOffice', 'profile.field.postOffice'],
      ['permanent-pinCode', 'profile.field.pinCode'],
      ['permanent-railwayStation', 'profile.field.railwayStation'],
    ];
    const cut = 'h1, h2, h3, label, legend, dt, dd, .rb-btn, nav a';

    for (const size of ['100', '120'] as const) {
      await setDisplayCookies(context, { size }, ORIGIN);
      for (const viewport of [V1280, V375]) {
        const at = `${size} ${String(viewport.width)}`;
        await page.setViewportSize(viewport);

        // The read view.
        await open(page, '/bn/profile');
        await expect(page.locator('html'), at).toHaveAttribute('lang', 'bn');
        await expect(page.locator('main h1'), at).toHaveText(bn('profile.title'));
        await expect(page.locator('main section.rb-profile-sec h2'), at).toHaveText([
          bn('profile.section.personal'),
          bn('profile.section.contact'),
          bn('profile.section.address'),
          bn('profile.section.education'),
          bn('shell.language'),
        ]);
        for (const [id, keys] of Object.entries(DT)) {
          await expect(page.locator(`#${id} dt`), `${at} ${id}`).toHaveText(keys.map(bn));
        }
        const edits = page.locator('main .rb-profile-sec-head a');
        await expect(edits.locator('span[aria-hidden="true"]'), at).toHaveText(
          Array<string>(4).fill(bn('profile.edit')),
        );
        await expect(edits.locator('.rb-sr'), at).toHaveText([
          bn('profile.edit.personal'),
          bn('profile.edit.address'),
          bn('profile.edit.education'),
          bn('profile.edit.languages'),
        ]);
        await expect(page.locator('#contact .rb-dd-sub'), at).toHaveText([
          bn('profile.help.mobile'),
          bn('profile.help.email'),
        ]);
        const husband = rowValue(page, 'personal', bn('profile.field.husbandName'));
        const mother = rowValue(page, 'personal', bn('profile.field.motherName'));
        const religion = rowValue(page, 'personal', bn('profile.field.religion'));
        expect(codePoints((await husband.textContent()) ?? ''), at).toEqual(codePoints(HUSBAND));
        expect(codePoints((await mother.textContent()) ?? ''), at).toEqual(codePoints(MOTHER));
        await expect(religion, at).toContainText(OTHER);
        await expect(religion.locator('[lang="en"]'), at).toHaveText('Others');
        const birth =
          (await rowValue(page, 'personal', bn('profile.field.dateOfBirth')).textContent()) ?? '';
        expect(birth, at).toMatch(/[০-৯]/);
        expect(birth, at).not.toMatch(/[0-9]/);
        const count = (await page.locator('.rb-inner-head .rb-badge').textContent()) ?? '';
        expect(count, at).toMatch(/[০-৯]/);
        expect(count, at).not.toMatch(/[0-9]/);
        await expect(page.locator('main .rb-profile-card .rb-id'), at).toHaveText(
          /^WBPRB\d{2}R\d{7}$/,
        );
        await expect(
          rowValue(page, 'address', bn('profile.field.permanentAddress')),
          at,
        ).toContainText('713303');
        await expect(rowValue(page, 'personal', bn('profile.field.aadhaar')), at).toContainText(
          'XXXX XXXX 2346',
        );
        expect.soft(await cutTexts(page, cut), `${at} read cut`).toEqual([]);

        // The saved text.
        await open(page, '/bn/profile?saved=personal');
        await expect(page.getByRole('status'), at).toHaveText(bn('profile.saved.personal'));

        // The personal form.
        await open(page, '/bn/profile?edit=personal');
        await expect(page.locator('#maritalStatus'), at).toHaveValue('married');
        await expect(page.locator('#religion'), at).toHaveValue('other');
        for (const [id, key] of PERSONAL_LABELS) {
          await expect(page.locator(`label[for="${id}"]`), `${at} ${id}`).toContainText(bn(key));
        }
        await expect(page.locator('main .rb-profile-note'), at).toHaveText(
          bn('field.requiredNote'),
        );
        await expect(page.locator('#husbandName'), at).toHaveValue(HUSBAND);
        await expect(page.locator('#motherName'), at).toHaveValue(MOTHER);
        await expect(page.locator('#religionOther'), at).toHaveValue(OTHER);
        for (const id of ['religion']) {
          const langs = await page
            .locator(`#${id} option`)
            .evaluateAll((all) => all.slice(1).map((o) => o.getAttribute('lang')));
          expect(langs.length, `${at} ${id}`).toBeGreaterThan(0);
          expect(new Set(langs), `${at} ${id}`).toEqual(new Set(['en']));
        }
        expect.soft(await cutTexts(page, cut), `${at} personal cut`).toEqual([]);
        expect.soft(await overlaps(page, 'label'), `${at} personal labels`).toEqual([]);

        // The address form.
        await open(page, '/bn/profile?edit=address');
        await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
        for (const [id, key] of ADDRESS_LABELS) {
          await expect(page.locator(`label[for="${id}"]`), `${at} ${id}`).toContainText(bn(key));
        }
        expect.soft(await cutTexts(page, cut), `${at} address cut`).toEqual([]);
        expect.soft(await overlaps(page, 'label'), `${at} address labels`).toEqual([]);
      }
    }
  });

  test('TC-R1-78-47 long names and spelling variants in the cells', async ({ page, world }) => {
    test.setTimeout(120_000);
    await emptyA2(page, world);
    await page.setViewportSize(V1280);
    const MOTHER = `${'A'.repeat(50)} ${'B'.repeat(49)}`;
    const HUSBAND = 'A'.repeat(45);
    await open(page, '/profile?edit=personal');
    // R1-93 (owner answer Q7 b): the state of permanent residence comes first.
    await chooseResidenceState(page);
    await page.locator('#fatherName').fill('Sk.  Abdul  Karim');
    await page.locator('#motherName').fill(MOTHER);
    await page.locator('#gender').selectOption({ label: 'Male' });
    await page.locator('#category').selectOption({ label: 'Unreserved (UR)' });
    await page.locator('#maritalStatus').selectOption('married');
    await page.locator('#husbandName').fill(HUSBAND);
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === PERSONAL_PUT,
    );
    await saveButton(page, 'en').click();
    expect((await answer).status()).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}/profile?saved=personal#personal`);

    await expect(rowValue(page, 'personal', "Father's name")).toHaveText('SK. ABDUL KARIM');
    await expect(rowValue(page, 'personal', "Mother's name")).toHaveText(MOTHER);
    await expect(rowValue(page, 'personal', "Husband's name in full")).toHaveText(HUSBAND);
    expect(await cutTexts(page, '#personal dd')).toEqual([]);
    const problems = await page.locator('#personal').evaluate((root) => {
      const found: string[] = [];
      const rows = Array.from(root.querySelectorAll('.rb-review-row'));
      const boxes = rows.map((row) => row.getBoundingClientRect());
      for (const [index, row] of rows.entries()) {
        const dd = row.querySelector('dd');
        if (dd === null) continue;
        const box = dd.getBoundingClientRect();
        const own = boxes[index];
        if (own !== undefined && box.right > own.right + 0.5) {
          found.push(
            `${dd.textContent.slice(0, 20)} right ${String(box.right)} > ${String(own.right)}`,
          );
        }
        for (const [other, rowBox] of boxes.entries()) {
          if (other === index) continue;
          const x = Math.min(box.right, rowBox.right) - Math.max(box.left, rowBox.left);
          const y = Math.min(box.bottom, rowBox.bottom) - Math.max(box.top, rowBox.top);
          if (x > 0.5 && y > 0.5)
            found.push(`${dd.textContent.slice(0, 20)} overlaps row ${String(other)}`);
        }
      }
      return found;
    });
    expect(problems).toEqual([]);

    // The form again: the 2 name cells span 2 columns.
    await open(page, '/profile?edit=personal');
    const spans = await grid(page, 'fatherName').evaluate((element) => {
      const style = getComputedStyle(element);
      const columns = style.gridTemplateColumns.split(' ').map(parseFloat);
      const gap = parseFloat(style.columnGap);
      const two = (columns[0] ?? 0) + (columns[1] ?? 0) + gap;
      return ['fatherName', 'motherName'].map((id) => {
        const cell = Array.from(element.children).find((child) =>
          child.contains(document.getElementById(id)),
        );
        return { id, width: cell?.getBoundingClientRect().width ?? 0, two };
      });
    });
    for (const span of spans) near(span.width, span.two, `${span.id} 2 columns`, 1);
  });

  test('TC-R1-78-57 W7 and W8 on the profile', async ({ page, context, world }) => {
    test.setTimeout(300_000);

    async function w8(label: string): Promise<void> {
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
      });
      const bottom = await bottomOf(page);
      expect
        .soft(bottom.footerTop, `${label} footer under main`)
        .toBeGreaterThanOrEqual(bottom.mainBottom - 0.5);
      expect.soft(['fixed', 'sticky'], `${label} position`).not.toContain(bottom.position);
      near(bottom.footerBottom, bottom.scrollHeight, `${label} footer bottom`, 1);
    }

    for (const who of ['FULL', 'EMPTY'] as const) {
      await world.reset();
      if (who === 'FULL') await fullA1(page, world);
      else await emptyA2(page, world);
      for (const size of ['100', '120'] as const) {
        await setDisplayCookies(context, { size }, ORIGIN);
        await page.setViewportSize(V375);
        for (const lang of LANGS) {
          const label = `${who} ${size} ${lang} 375`;
          await open(page, langPath('/profile', lang));
          await page.evaluate(() => {
            window.scrollTo(0, 0);
          });
          const banner = await boxOf(page.getByRole('banner'));
          expect
            .soft(banner.bottom, `${label} banner`)
            .toBeLessThanOrEqual((size === '120' ? 86.4 : 72) + 0.5);
          expect.soft(await inFirstScreen(page, page.locator('h1')), `${label} h1`).toBe(true);
          expect
            .soft(
              await inFirstScreen(page, page.locator('main .rb-profile-card')),
              `${label} strip`,
            )
            .toBe(true);
          await w8(label);
        }
      }
      await setDisplayCookies(context, { size: '100' }, ORIGIN);
      await page.setViewportSize({ width: 1280, height: 1400 });
      for (const lang of LANGS) {
        await open(page, langPath('/profile', lang));
        await w8(`${who} ${lang} 1280x1400`);
      }
    }
  });
});
