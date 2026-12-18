// The anchors of the profile forms (PR #70) in layout A (R1-78): Edit opens the form at its
// section, Cancel and Save go back to the same section (TC-R1-78-22 to -24). The selectors do not
// depend on the layout of the forms (ids, roles, labels, URLs, requests), so the tests pass before
// and after the forms change. The test data is synthetic.
import { t, type Lang, type MessageKey } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { V1280, V375 } from '../../helpers';
import { expect, test } from '../fixtures';
import { rowValue } from '../page-helpers';
import { AA2, ORIGIN } from '../world';
import { FORMS, fullA1, langPath, loaded, recordPuts } from './world-a';

const LANGS: readonly Lang[] = ['en', 'bn'];
const EDIT_SECTIONS = ['personal', 'address', 'education', 'languages'] as const;
const EDIT_KEYS = {
  personal: 'profile.edit.personal',
  address: 'profile.edit.address',
  education: 'profile.edit.education',
  languages: 'profile.edit.languages',
} as const;

/**
 * After the load: the top of the element is from -0.5 to 8 px in the viewport, or the page is at
 * its end (1 px) and the top is in the viewport.
 */
async function atTop(page: Page, selector: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((sel) => {
          const element = document.querySelector(sel);
          if (element === null) return `${sel} missing`;
          const top = element.getBoundingClientRect().top;
          if (top >= -0.5 && top <= 8) return 'ok';
          const end =
            Math.abs(window.scrollY + window.innerHeight - document.documentElement.scrollHeight) <=
            1;
          if (end && top >= -0.5 && top < window.innerHeight) return 'ok';
          return `${sel} top ${String(top)}, scrollY ${String(window.scrollY)}`;
        }, selector),
      { message: `${selector} at the top` },
    )
    .toBe('ok');
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
}

/** The ids of the elements before and after #id in .rb-profile-main. */
async function neighbours(page: Page, id: string): Promise<[string, string]> {
  return page
    .locator(`#${id}`)
    .evaluate((element) => [
      element.previousElementSibling?.id ?? '',
      element.nextElementSibling?.id ?? '',
    ]);
}

function nepali(page: Page, lang: Lang): Locator {
  return page
    .getByRole('group', { name: t(lang, 'profile.language.nepali') })
    .getByLabel(t(lang, 'profile.ability.read_write_speak'), { exact: true });
}

function primary(page: Page, lang: Lang, query: string): Locator {
  const name = query.includes('remove=1')
    ? t(lang, 'profile.aadhaar.removeConfirm')
    : t(lang, 'profile.save');
  return page.locator('main').getByRole('button', { name, exact: true });
}

test.describe('the anchors of the profile forms in layout A', () => {
  test('TC-R1-78-22 Edit opens the form at its section', async ({ page, world }) => {
    test.setTimeout(180_000);
    await fullA1(page, world);
    for (const size of [V1280, V375]) {
      await page.setViewportSize(size);
      for (const lang of LANGS) {
        const profile = langPath('/profile', lang);
        const at = `${String(size.width)} ${lang}`;
        await open(page, profile);
        for (const section of EDIT_SECTIONS) {
          const area = page.locator(`#${section}`);
          const title = (await area.locator('h2').first().textContent()) ?? '';
          const around = await neighbours(page, section);
          expect(await area.evaluate((element) => element.parentElement?.className)).toContain(
            'rb-profile-main',
          );
          await area.getByRole('link', { name: t(lang, EDIT_KEYS[section]), exact: true }).click();
          await expect(page, `${at} ${section}`).toHaveURL(
            `${ORIGIN}${profile}?edit=${section}#${section}`,
          );
          await expect(page.locator(`#${section} form`)).toBeVisible();
          // The first h2 of the area: the title of the section (the form can have more headings).
          await expect(page.locator(`#${section} h2`).first()).toHaveText(title);
          expect(await neighbours(page, section), `${at} ${section}`).toEqual(around);
          await atTop(page, `#${section}`);
          if (section !== 'personal') {
            expect(await page.evaluate(() => window.scrollY), `${at} ${section}`).toBeGreaterThan(
              0,
            );
          }
          await open(page, profile);
        }

        // The Aadhaar row: Change and Remove open their forms at the personal details.
        const aadhaarLabel = t(lang, 'profile.field.aadhaar');
        for (const [key, query] of [
          ['review.change', '?edit=aadhaar'],
          ['upload.remove', '?edit=aadhaar&remove=1'],
        ] as const) {
          await rowValue(page, 'personal', aadhaarLabel)
            .getByRole('link', { name: `${t(lang, key)} ${aadhaarLabel}`, exact: true })
            .click();
          await expect(page, `${at} ${query}`).toHaveURL(`${ORIGIN}${profile}${query}#personal`);
          await expect(page.locator('#personal form')).toBeVisible();
          await atTop(page, '#personal');
          await expect(page.locator('#personal h2').first()).toHaveText(
            t(lang, 'profile.section.personal'),
          );
          await open(page, profile);
        }
      }
    }
  });

  test('TC-R1-78-23 Cancel goes back to the same section', async ({ page, world }) => {
    test.setTimeout(180_000);
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    const puts = recordPuts(page);
    for (const lang of LANGS) {
      const profile = langPath('/profile', lang);
      const changes: Record<string, () => Promise<void>> = {
        '?edit=personal': () => page.locator('#fatherName').fill('X'),
        '?edit=address': () => page.locator('#permanent-pinCode').fill('700001'),
        '?edit=education': () => page.locator('#items-1-grade').fill('B'),
        '?edit=languages': () => nepali(page, lang).check(),
        '?edit=aadhaar': () => page.locator('#aadhaar').fill(AA2),
        '?edit=aadhaar&remove=1': () => Promise.resolve(),
      };
      const stored: Record<string, () => Promise<void>> = {
        personal: () =>
          expect(rowValue(page, 'personal', t(lang, 'profile.field.fatherName'))).toHaveText(
            'SUBRATA MONDAL',
          ),
        address: () =>
          expect(rowValue(page, 'address', t(lang, 'profile.field.permanentAddress'))).toHaveText(
            /713303$/,
          ),
        education: () =>
          expect(page.locator('#education')).toContainText(`${t(lang, 'profile.field.grade')} A+`),
        languages: () =>
          expect(rowValue(page, 'languages', t(lang, 'profile.language.nepali'))).toHaveText(
            t(lang, 'profile.ability.none'),
          ),
        aadhaar: () =>
          expect(rowValue(page, 'personal', t(lang, 'profile.field.aadhaar'))).toContainText(
            'XXXX XXXX 2346',
          ),
      };
      for (const form of FORMS) {
        const at = `${lang} ${form.query}`;
        await open(page, `${profile}${form.query}`);
        await expect(page.locator(`#${form.anchor} form`), at).toBeVisible();
        await (changes[form.query] ?? (() => Promise.resolve()))();
        await page
          .locator('main')
          .getByRole('link', { name: t(lang, 'profile.cancel'), exact: true })
          .click();
        await expect(page, at).toHaveURL(`${ORIGIN}${profile}#${form.anchor}`);
        await atTop(page, `#${form.anchor}`);
        const check = form.saved.startsWith('aadhaar') ? stored.aadhaar : stored[form.anchor];
        await check?.();
        await expect(page.getByRole('status'), at).toHaveCount(0);
      }
    }
    expect(puts).toEqual([]);
  });

  test('TC-R1-78-24 Save goes back to the same section', async ({ page, world }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(V1280);
    const puts = recordPuts(page);
    for (const lang of LANGS) {
      const profile = langPath('/profile', lang);
      const changes: Record<string, () => Promise<void>> = {
        '?edit=personal': () => page.locator('#motherName').fill('রহিমা বিবি'),
        '?edit=address': async () => {
          await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
          await page.locator('#confirmPermanentStateCode').selectOption('IN-WB');
          await page.locator('#permanent-pinCode').fill('713304');
        },
        '?edit=education': () => page.locator('#items-1-grade').fill('B+'),
        '?edit=languages': () => nepali(page, lang).check(),
        '?edit=aadhaar': () => page.locator('#aadhaar').fill(AA2),
        '?edit=aadhaar&remove=1': () => Promise.resolve(),
      };
      const saved: Record<string, () => Promise<void>> = {
        '?edit=personal': () =>
          expect(rowValue(page, 'personal', t(lang, 'profile.field.motherName'))).toHaveText(
            'রহিমা বিবি',
          ),
        '?edit=address': () =>
          expect(rowValue(page, 'address', t(lang, 'profile.field.permanentAddress'))).toHaveText(
            /713304$/,
          ),
        '?edit=education': () =>
          expect(page.locator('#education')).toContainText(`${t(lang, 'profile.field.grade')} B+`),
        '?edit=languages': () =>
          expect(rowValue(page, 'languages', t(lang, 'profile.language.nepali'))).toHaveText(
            t(lang, 'profile.ability.read_write_speak'),
          ),
        '?edit=aadhaar': () =>
          expect(rowValue(page, 'personal', t(lang, 'profile.field.aadhaar'))).toContainText(
            'XXXX XXXX 1012',
          ),
        '?edit=aadhaar&remove=1': () =>
          expect(rowValue(page, 'personal', t(lang, 'profile.field.aadhaar'))).toContainText(
            t(lang, 'profile.notGiven'),
          ),
      };
      for (const form of FORMS) {
        const at = `${lang} ${form.query}`;
        // A new FULL state for each form.
        await world.reset();
        await fullA1(page, world);
        const before = puts.length;
        await open(page, `${profile}${form.query}`);
        await expect(page.locator(`#${form.anchor} form`), at).toBeVisible();
        await (changes[form.query] ?? (() => Promise.resolve()))();
        await primary(page, lang, form.query).click();
        const url = `${ORIGIN}${profile}?saved=${form.saved}#${form.anchor}`;
        await expect(page, at).toHaveURL(url);
        await atTop(page, `#${form.anchor}`);
        await saved[form.query]?.();
        const status = page.getByRole('status');
        await expect(status, at).toHaveCount(1);
        await expect(status, at).toHaveText(t(lang, `profile.saved.${form.saved}` as MessageKey));
        await expect(
          page.locator(`#${form.anchor} .rb-profile-sec-head [role="status"]`),
          at,
        ).toHaveCount(1);

        await page.reload();
        await loaded(page);
        await expect(page, at).toHaveURL(url);
        await atTop(page, `#${form.anchor}`);
        await saved[form.query]?.();
        expect(puts.length - before, at).toBe(1);
      }
    }
  });
});
