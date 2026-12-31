// The accessibility of the profile in layout A (R1-78, revamp §2, §6.3): axe in each theme with
// the contrast of the small texts (TC-R1-78-40), the keyboard order of the read view and of the
// forms (TC-R1-78-41, -42), the target sizes (TC-R1-78-45), and 1 h1, the title and the heading
// levels (TC-R1-78-48). The test data is synthetic.
import { t, type Lang } from '@prb/ui';
import { contrastRatio } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { axeViolations, backgroundOf, setDisplayCookies, THEMES, V1280, V375 } from '../../helpers';
import { expect, test } from '../fixtures';
import { ORIGIN, type World } from '../world';
import {
  FORMS,
  emptyA2,
  fullA1,
  langPath,
  loaded,
  oldA1,
  openMenu,
  smallTargetsA,
} from './world-a';

const LANGS: readonly Lang[] = ['en', 'bn'];
const SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'] as const;

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
  await expect(page.locator('h1')).toBeVisible();
}

function saveButton(page: Page, lang: Lang): Locator {
  return page.locator('main').getByRole('button', { name: t(lang, 'profile.save'), exact: true });
}

function summary(page: Page): Locator {
  return page.locator('main [role="alert"]');
}

/** PERSONAL_ERR: the personal form with Married and Others chosen and Save clicked (6 errors; R1-93:
 *  the state of permanent residence of the empty profile is the 6th). */
async function personalErrors(page: Page, lang: Lang): Promise<void> {
  await open(page, langPath('/profile?edit=personal', lang));
  await page.locator('#maritalStatus').selectOption('married');
  await expect(page.locator('#husbandName')).toBeVisible();
  await page.locator('#religion').selectOption('other');
  await expect(page.locator('#religionOther')).toBeVisible();
  await saveButton(page, lang).click();
  await expect(summary(page).locator('a')).toHaveCount(6);
}

/** ADDRESS_ERR: no PIN code and Save. R1-93: the saved state is locked, so the error is not the
 *  confirmation of the state. */
async function addressError(page: Page, lang: Lang): Promise<void> {
  await open(page, langPath('/profile?edit=address', lang));
  await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
  await page.locator('#permanent-pinCode').fill('');
  await saveButton(page, lang).click();
  await expect(page.locator('#permanent-pinCode-error')).toBeVisible();
}

/** EDUCATION_ERR: Save with marks above 100 (R1-153: no marks and no grade is not an error). */
async function educationErrors(page: Page, lang: Lang): Promise<void> {
  await open(page, langPath('/profile?edit=education', lang));
  await page.locator('#items-0-marks').fill('101');
  await saveButton(page, lang).click();
  await expect(page.locator('#items-0-marks-error')).toBeVisible();
}

/** The heading levels of main in DOM order. */
async function headingLevels(page: Page): Promise<number[]> {
  return page
    .locator('main')
    .evaluate((root) =>
      Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) => Number(h.tagName[1])),
    );
}

/** No heading level goes up by more than 1, and the first is the h1. */
function noSkip(levels: readonly number[]): boolean {
  return levels.every((level, index) => level <= (index === 0 ? 1 : (levels[index - 1] ?? 0) + 1));
}

/** The landmarks and the headings of TC-R1-78-40. */
async function structure(page: Page, label: string): Promise<void> {
  await expect.soft(page.locator('h1'), label).toHaveCount(1);
  await expect.soft(page.locator('main#main'), label).toHaveCount(1);
  await expect.soft(page.getByRole('banner'), label).toHaveCount(1);
  await expect.soft(page.getByRole('contentinfo'), label).toHaveCount(1);
  const levels = await headingLevels(page);
  expect.soft(noSkip(levels), `${label} levels ${levels.join(' ')}`).toBe(true);
  const outside = await page.locator('main').evaluate((root) =>
    Array.from(root.querySelectorAll('h2'))
      .filter((h) => h.closest('section') === null)
      .map((h) => h.textContent.trim()),
  );
  expect.soft(outside, `${label} h2 outside a section`).toEqual([]);
}

/** Each control with aria-invalid="true" names an element with text in aria-describedby. */
async function errorsLinked(page: Page, label: string): Promise<void> {
  const problems = await page.locator('main').evaluate((root) => {
    const found: string[] = [];
    const invalid = Array.from(root.querySelectorAll('[aria-invalid="true"]'));
    if (invalid.length === 0) found.push('no control with aria-invalid');
    for (const control of invalid) {
      const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
      const texts = ids.map((id) => document.getElementById(id)?.textContent.trim() ?? '');
      if (!texts.some((text) => text !== '')) found.push(`${control.id}: ${ids.join(' ')}`);
    }
    return found;
  });
  expect.soft(problems, `${label} aria-describedby`).toEqual([]);
}

/** The contrast of the text of the first visible match to its ground: ≥ 4.5 (≥ 7 in contrast). */
async function textContrast(
  page: Page,
  selector: string,
  theme: string,
  label: string,
): Promise<void> {
  const least = theme === 'contrast' ? 7 : 4.5;
  const element = page.locator(selector).filter({ visible: true }).first();
  await expect(element, `${label} ${selector}`).toBeVisible();
  const color = await element.evaluate((e) => getComputedStyle(e).color);
  const ground = await element.evaluate(backgroundOf);
  expect
    .soft(contrastRatio(color, ground), `${label} ${selector} ${color} on ${ground}`)
    .toBeGreaterThanOrEqual(least);
}

/** The border of the read-only value to the ground of its card: ≥ 3. */
async function borderContrast(page: Page, label: string): Promise<void> {
  const value = page.locator('main .rb-rofield-value').first();
  await expect(value, label).toBeVisible();
  const color = await value.evaluate((e) => getComputedStyle(e).borderTopColor);
  const ground = await value
    .locator('xpath=ancestor::section[contains(@class, "rb-profile-sec")][1]')
    .evaluate(backgroundOf);
  expect
    .soft(contrastRatio(color, ground), `${label} rofield border ${color} on ${ground}`)
    .toBeGreaterThanOrEqual(3);
}

interface PageCase {
  name: string;
  run: (page: Page, lang: Lang) => Promise<void>;
}

const FULL_PAGES: readonly PageCase[] = [
  { name: 'READ_FULL', run: (page, lang) => open(page, langPath('/profile', lang)) },
  {
    name: 'READ_SAVED',
    run: (page, lang) => open(page, langPath('/profile?saved=personal', lang)),
  },
  ...FORMS.map((form) => ({
    name: form.query,
    run: (page: Page, lang: Lang) => open(page, langPath(`/profile${form.query}`, lang)),
  })),
  { name: 'ADDRESS_ERR', run: addressError },
];
const OLD_PAGES: readonly PageCase[] = [
  { name: 'READ_OLD', run: (page, lang) => open(page, langPath('/profile', lang)) },
  { name: 'EDUCATION_ERR', run: educationErrors },
];
const EMPTY_PAGES: readonly PageCase[] = [{ name: 'PERSONAL_ERR', run: personalErrors }];
const ERROR_PAGES = new Set(['ADDRESS_ERR', 'EDUCATION_ERR', 'PERSONAL_ERR']);

/**
 * Puts window.rbNameOf in the page: the name of an element as a screen reader reads it (the
 * aria-label, the label of a control without the mark *, else the text without the aria-hidden
 * parts).
 */
async function installNameOf(page: Page): Promise<void> {
  await page.evaluate(() => {
    const nameOf = (element: Element): string => {
      const own = element.getAttribute('aria-label');
      if (own !== null) return own.trim();
      if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) {
        const label = element.labels?.[0];
        if (label !== undefined) return label.textContent.replace(/\*\s*$/, '').trim();
      }
      const parts: string[] = [];
      const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
          parts.push(node.textContent ?? '');
          return;
        }
        if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return;
        for (const child of Array.from(node.childNodes)) walk(child);
      };
      walk(element);
      return parts.join('').replace(/\s+/g, ' ').trim();
    };
    (window as unknown as { rbNameOf: typeof nameOf }).rbNameOf = nameOf;
  });
}

interface Stop {
  name: string;
  id: string;
  outlineWidth: string;
  outlineStyle: string;
  width: number;
  height: number;
  top: number;
  bannerBottom: number;
  bannerPosition: string;
  inMain: boolean;
  inForm: boolean;
}

/** The focused element. */
async function focused(page: Page): Promise<Stop | null> {
  return page.evaluate(() => {
    const nameOf = (window as unknown as { rbNameOf: (e: Element) => string }).rbNameOf;
    const element = document.activeElement as HTMLElement | null;
    if (element === null || element === document.body) return null;
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const banner = document.querySelector('header');
    return {
      name: nameOf(element),
      id: element.id,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
      width: box.width,
      height: box.height,
      top: box.top,
      bannerBottom: banner?.getBoundingClientRect().bottom ?? 0,
      bannerPosition: banner === null ? '' : getComputedStyle(banner).position,
      inMain: element.closest('main#main') !== null,
      inForm: element.closest('main form') !== null,
    };
  });
}

test.describe('the accessibility of the profile in layout A', () => {
  test('TC-R1-78-40 axe in Standard, Dark and High contrast', async ({ page, context, world }) => {
    test.setTimeout(900_000);
    const groups: {
      name: string;
      seed: (p: Page, w: World) => Promise<unknown>;
      pages: readonly PageCase[];
    }[] = [
      { name: 'FULL', seed: fullA1, pages: FULL_PAGES },
      { name: 'OLD', seed: oldA1, pages: OLD_PAGES },
      { name: 'EMPTY', seed: emptyA2, pages: EMPTY_PAGES },
    ];
    for (const group of groups) {
      await world.reset();
      await group.seed(page, world);
      for (const theme of THEMES) {
        await test.step(`${group.name} ${theme}`, async () => {
          await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
          for (const lang of LANGS) {
            for (const mode of ['1280', '375 closed', '375 open'] as const) {
              await page.setViewportSize(mode === '1280' ? V1280 : V375);
              for (const pageCase of group.pages) {
                const label = `${pageCase.name} ${theme} ${lang} ${mode}`;
                await pageCase.run(page, lang);
                if (mode === '375 open') await openMenu(page, t(lang, 'shell.menu'));
                expect.soft(await axeViolations(page), label).toEqual([]);
                if (mode !== '1280') continue;
                await structure(page, label);
                if (ERROR_PAGES.has(pageCase.name)) await errorsLinked(page, label);
                if (pageCase.name === '?edit=aadhaar') {
                  expect
                    .soft(
                      (await page.locator('#aadhaar').getAttribute('aria-describedby'))?.split(' '),
                      label,
                    )
                    .toContain('aadhaar-hint');
                }
                if (lang !== 'en') continue;
                if (pageCase.name === 'READ_SAVED') {
                  await textContrast(page, 'main .rb-profile-saved', theme, label);
                }
                if (pageCase.name === 'READ_FULL') {
                  await textContrast(page, 'main .rb-dd-sub', theme, label);
                  await textContrast(page, 'main dt', theme, label);
                }
                if (pageCase.name === '?edit=personal') {
                  await textContrast(page, 'main .rb-profile-note', theme, label);
                  await textContrast(page, 'main .rb-hint', theme, label);
                  await borderContrast(page, label);
                }
              }
            }
          }
        });
      }
    }
  });

  test('TC-R1-78-41 keyboard order on the read view', async ({ page, world }) => {
    test.setTimeout(120_000);
    await oldA1(page, world, { aadhaar: true });
    const expected = [
      // R1-152: the link to the preview of the profile.
      'See all your details on one page',
      'Personal details',
      'Contact details (Complete)',
      'Address (Complete)',
      'Education (Complete)',
      'Language (Complete)',
      'Edit personal details',
      'Edit personal details',
      'Change Aadhaar number (optional)',
      'Remove Aadhaar number (optional)',
      'Change mobile number',
      'Change email ID',
      'Edit address',
      'Edit education',
      'Edit language',
    ];
    for (const [name, viewport] of [
      ['(a)', V1280],
      ['(b)', V375],
    ] as const) {
      await page.setViewportSize(viewport);
      await open(page, '/profile');
      await installNameOf(page);
      await page.locator('a.rb-skip').focus();
      await page.keyboard.press('Enter');
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.closest('main#main') != null))
        .toBe(true);
      const stops: Stop[] = [];
      for (let index = 0; index < 40; index += 1) {
        await page.keyboard.press('Tab');
        const stop = await focused(page);
        if (stop === null || !stop.inMain) break;
        stops.push(stop);
      }
      expect(
        stops.map((stop) => stop.name),
        name,
      ).toEqual(expected);
      for (const stop of stops) {
        const at = `${name} ${stop.name}`;
        expect.soft(stop.outlineWidth, at).toBe('3px');
        expect.soft(stop.outlineStyle, at).toBe('solid');
        expect.soft(stop.width, at).toBeGreaterThan(0);
        expect.soft(stop.height, at).toBeGreaterThan(0);
        if (['fixed', 'sticky'].includes(stop.bannerPosition)) {
          expect
            .soft(stop.top, `${at} under the banner`)
            .toBeGreaterThanOrEqual(stop.bannerBottom - 0.5);
        }
      }
      // Each link of the section list moves to its card.
      const nav = page.getByRole('navigation', { name: t('en', 'profile.sectionsNav') });
      for (const section of SECTIONS) {
        await nav.locator(`a[href="#${section}"]`).focus();
        await page.keyboard.press('Enter');
        await expect(page, `${name} ${section}`).toHaveURL(new RegExp(`#${section}$`));
        await expect
          .poll(
            () =>
              page.locator(`#${section}`).evaluate((element) => {
                const top = element.getBoundingClientRect().top;
                return top >= -0.5 && top < window.innerHeight;
              }),
            { message: `${name} ${section} in the viewport` },
          )
          .toBe(true);
      }
    }
  });

  test('TC-R1-78-42 keyboard order in the forms', async ({ page, world }) => {
    test.setTimeout(180_000);
    await oldA1(page, world);
    for (const [name, viewport] of [
      ['1280', V1280],
      ['375', V375],
    ] as const) {
      await page.setViewportSize(viewport);
      for (const form of FORMS) {
        const at = `${name} ${form.query}`;
        await open(page, `/profile${form.query}`);
        // The master selects of the address are disabled until their lists load: wait for the
        // last one, so that the expected order and the Tab walk see the same controls.
        if (form.query === '?edit=address') {
          await expect(page.locator('#permanent-policeStationCode'), at).toBeEnabled();
        }
        // The expected order: the visible controls in DOM order (1 radio of each group: the
        // checked one, else the first), then the 2 buttons of the foot.
        await installNameOf(page);
        const expected = await page.locator('main form').evaluate((root) => {
          const nameOf = (window as unknown as { rbNameOf: (e: Element) => string }).rbNameOf;
          const groups = new Set<string>();
          const list: string[] = [];
          const all = Array.from(
            root.querySelectorAll<HTMLElement>('input, select, textarea, button, a[href]'),
          );
          for (const element of all) {
            if (element.getClientRects().length === 0) continue;
            if (element instanceof HTMLInputElement && element.type === 'hidden') continue;
            if ((element as HTMLInputElement).disabled || element.tabIndex < 0) continue;
            if (element instanceof HTMLInputElement && element.type === 'radio') {
              if (groups.has(element.name)) continue;
              const group = all.filter(
                (other) =>
                  other instanceof HTMLInputElement &&
                  other.type === 'radio' &&
                  other.name === element.name,
              ) as HTMLInputElement[];
              const stop = group.find((radio) => radio.checked) ?? group[0];
              groups.add(element.name);
              if (stop !== undefined) list.push(stop.id === '' ? nameOf(stop) : stop.id);
              continue;
            }
            list.push(element.id === '' ? nameOf(element) : element.id);
          }
          return list;
        });
        const primary = form.query.includes('remove=1')
          ? t('en', 'profile.aadhaar.removeConfirm')
          : t('en', 'profile.save');
        expect(expected.slice(-2), at).toEqual([primary, t('en', 'profile.cancel')]);
        if (form.query === '?edit=personal') {
          expect(expected, at).toEqual([
            // R1-152: the name and the date of birth are inputs before the first submit.
            'name',
            'dateOfBirth-day',
            'dateOfBirth-month',
            'dateOfBirth-year',
            'fatherName',
            'motherName',
            'gender',
            'category',
            'obcCommunity',
            'maritalStatus',
            'religion',
            'Save',
            'Cancel',
          ]);
        }
        await page
          .locator('main form')
          .locator('input, select, button, a[href]')
          .filter({ visible: true })
          .first()
          .focus();
        const stops: string[] = [];
        const boxes: {
          cell: DOMRectLike;
          control: DOMRectLike;
          grid: number;
          cellIndex: number;
        }[] = [];
        for (let index = 0; index < 60; index += 1) {
          const stop = await focused(page);
          if (stop === null || !stop.inForm) break;
          stops.push(stop.id === '' ? stop.name : stop.id);
          boxes.push(await placeOf(page));
          await page.keyboard.press('Tab');
        }
        expect(stops, at).toEqual(expected);
        for (let index = 1; index < boxes.length; index += 1) {
          const a = boxes[index - 1];
          const b = boxes[index];
          if (a === undefined || b === undefined || a.grid < 0 || a.grid !== b.grid) continue;
          const pair = `${at} ${stops[index - 1] ?? ''} -> ${stops[index] ?? ''}`;
          const same = a.cellIndex === b.cellIndex;
          const first = same ? a.control : a.cell;
          const second = same ? b.control : b.cell;
          const under = second.top >= first.bottom - 0.5;
          // The same row: the 2 boxes overlap in height (a cell can be aligned to the row end).
          const right =
            Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 0.5 &&
            second.left > first.left;
          // R1-152: the 3 boxes of the date of birth are in 1 row at each width.
          const date =
            same && [stops[index - 1], stops[index]].every((id) => id?.startsWith('dateOfBirth-'));
          if (name === '1280' || date) expect.soft(under || right, pair).toBe(true);
          else expect.soft(under, pair).toBe(true);
        }
      }
    }

    // The personal form: Married and Others with the arrow keys; Save with an error.
    for (const viewport of [V1280, V375]) {
      const at = String(viewport.width);
      await page.setViewportSize(viewport);
      await open(page, '/profile?edit=personal');
      const status = page.locator('#maritalStatus');
      await status.focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(status, at).toHaveValue('married');
      await expect(status, at).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator('#husbandName'), at).toBeFocused();
      await page.keyboard.press('Tab');
      const religion = page.locator('#religion');
      await expect(religion, at).toBeFocused();
      for (let step = 0; step < 8; step += 1) await page.keyboard.press('ArrowDown');
      await expect(religion, at).toHaveValue('other');
      await page.keyboard.press('Tab');
      const other = page.locator('#religionOther');
      await expect(other, at).toBeFocused();
      await saveButton(page, 'en').focus();
      await page.keyboard.press('Enter');
      await expect(summary(page), at).toBeFocused();
      await page.keyboard.press('Tab');
      const link = summary(page).locator('a').first();
      await expect(link, at).toBeFocused();
      const href = (await link.getAttribute('href')) ?? '';
      await page.keyboard.press('Enter');
      await expect(page.locator(href), at).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator(href), at).not.toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator(href), at).toBeFocused();
    }
  });

  test('TC-R1-78-45 touch targets on a phone, click targets on a desktop', async ({
    page,
    world,
  }) => {
    test.setTimeout(240_000);

    async function targets(path: string, label: string): Promise<void> {
      await page.setViewportSize(V1280);
      await open(page, path);
      expect.soft(await smallTargetsA(page, 24), `${label} 1280`).toEqual([]);
      await page.setViewportSize(V375);
      await open(page, path);
      expect.soft(await smallTargetsA(page, 44), `${label} 375`).toEqual([]);
      const low = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
            'main input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), main select',
          ),
        )
          .filter((control) => control.getClientRects().length > 0)
          .map((control) => ({ id: control.id, height: control.getBoundingClientRect().height }))
          .filter((control) => control.height < 44 - 0.5),
      );
      expect.soft(low, `${label} text inputs and selects`).toEqual([]);
    }

    await fullA1(page, world);
    for (const lang of LANGS) {
      for (const path of ['/profile', ...FORMS.map((form) => `/profile${form.query}`)]) {
        await targets(langPath(path, lang), `FULL ${langPath(path, lang)}`);
      }
    }
    await world.reset();
    await oldA1(page, world);
    for (const lang of LANGS) {
      await targets(langPath('/profile', lang), `OLD ${langPath('/profile', lang)}`);
    }
  });

  test('TC-R1-78-48 1 h1, the title and the heading levels', async ({ page, world }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(V1280);
    await fullA1(page, world);
    // The titles of /profile and /bn/profile on main (5ecf0bd3), recorded before the build: the
    // default title of the portal (the profile page has no title of its own on main).
    const TITLES: Readonly<Record<Lang, string>> = {
      en: 'WBPRB Recruitment Portal',
      bn: 'পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ: নিয়োগ পোর্টাল',
    };
    const pages: { path: string; lang: Lang }[] = [
      { path: '/profile', lang: 'en' },
      { path: '/bn/profile', lang: 'bn' },
      ...FORMS.map((form) => ({ path: `/profile${form.query}`, lang: 'en' as const })),
    ];
    for (const { path, lang } of pages) {
      await open(page, path);
      await expect.soft(page.locator('h1'), path).toHaveCount(1);
      await expect.soft(page.locator('main h1'), path).toHaveText(t(lang, 'profile.title'));
      expect.soft(await page.title(), path).toBe(TITLES[lang]);
      await expect
        .soft(page.locator('.rb-profile-card h1, .rb-profile-card h2, .rb-profile-card h3'), path)
        .toHaveCount(0);
      const sections = page.locator('main section.rb-profile-sec');
      await expect.soft(sections, path).toHaveCount(5);
      const withoutH2 = await sections.evaluateAll((all) =>
        all.filter((section) => section.querySelector('h2') === null).map((s) => s.id),
      );
      expect.soft(withoutH2, path).toEqual([]);
      const levels = await headingLevels(page);
      expect.soft(noSkip(levels), `${path} levels ${levels.join(' ')}`).toBe(true);
    }
  });
});

interface DOMRectLike {
  top: number;
  bottom: number;
  left: number;
}

/** The boxes of the focused control and of its cell in the field grid (grid -1: not in a grid). */
async function placeOf(
  page: Page,
): Promise<{ cell: DOMRectLike; control: DOMRectLike; grid: number; cellIndex: number }> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    const grids = Array.from(document.querySelectorAll('main .rb-fieldgrid'));
    const grid = element.closest('.rb-fieldgrid');
    const box = (e: Element): DOMRectLike => {
      const r = e.getBoundingClientRect();
      return { top: r.top + window.scrollY, bottom: r.bottom + window.scrollY, left: r.left };
    };
    if (grid === null)
      return { cell: box(element), control: box(element), grid: -1, cellIndex: -1 };
    const cells = Array.from(grid.children);
    const cell = cells.find((child) => child.contains(element)) ?? element;
    return {
      cell: box(cell),
      control: box(element),
      grid: grids.indexOf(grid),
      cellIndex: cells.indexOf(cell),
    };
  });
}
