// R1-150 in the browser: a candidate with a session goes to the advertisement and to the guide "How to
// apply" from the list of the advertisements, the application form, My applications and the menu. The
// guide is a copy of the test guide with 4 of its steps for the invented drive t_guide_2018. The
// candidate is invented.
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mergeTests, type Locator, type Page } from '@playwright/test';
import { t, type Lang } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import { GUIDE_FILE, guideFiles, parseGuide } from '../../../lib/guide-format';
import { E2E_GUIDES_DIR } from '../../guides-dir';
import { axeViolations, setDisplayCookies, V1280, V390 } from '../../helpers';
import { test as appsBase } from '../applications/applications-world';
import { linkName } from '../home/home-world';
import { ORIGIN } from '../world';
import { ADDR_PLAIN } from './area-world';
import { expect, GUIDE_DRIVE, T_GUIDE, test as guideBase } from './guide-world';

const test = mergeTests(guideBase, appsBase);

const FOLDER = join(E2E_GUIDES_DIR, GUIDE_DRIVE);
const FIXTURE = new URL('../../../test/fixtures/guides/t_guide/', import.meta.url);
const STEPS = ['sign-up', 'form-personal', 'form-papers', 'photo'];
const NAMES = { en: 'Guide test drive 2018', bn: 'নির্দেশিকা পরীক্ষামূলক ড্রাইভ ২০১৮' };
const LANGS: readonly Lang[] = ['en', 'bn'];
const VIEWS = [V1280, V390];

const at = (lang: Lang, path: string): string => `${lang === 'bn' ? '/bn' : ''}${path}`;
const DRIVE = `/drives/${GUIDE_DRIVE}`;
const GUIDE = `${DRIVE}/how-to-apply`;

/** The test guide in the folder of the drive, with the step IDs of STEPS and a picture for each. */
async function putGuide(): Promise<void> {
  const source = parseGuide(JSON.parse(await readFile(new URL(GUIDE_FILE, FIXTURE), 'utf8')));
  const [first] = source?.steps ?? [];
  if (source === null || first === undefined) throw new Error('the test guide is not correct');
  const { width, height, file } = first.shots.desktop;
  const steps = STEPS.map((id) => ({
    ...first,
    id,
    shots: { desktop: { file: `${id}-${file}`, width, height } },
    fields: first.fields.map((field) => ({ ...field, boxes: { desktop: field.boxes.desktop } })),
  }));
  const guide = parseGuide({ ...source, driveCode: GUIDE_DRIVE, steps });
  if (guide === null) throw new Error('the guide of this test is not correct');
  await rm(FOLDER, { recursive: true, force: true });
  await mkdir(FOLDER, { recursive: true });
  for (const name of guideFiles(guide)) await copyFile(new URL(file, FIXTURE), join(FOLDER, name));
  await writeFile(join(FOLDER, GUIDE_FILE), JSON.stringify(guide));
}

/** The link with this exact name. */
const linkIn = (root: Locator, name: string): Locator =>
  root.getByRole('link', { name, exact: true });

/** The link with a visible text and the name of the drive, which only a screen reader reads. */
const linkOf = (root: Locator, text: string, name: string): Locator =>
  linkIn(root, linkName(text, name));

/** The link has the target size of its view, and the page has no side scroll. */
async function checkLink(page: Page, link: Locator, where: string): Promise<void> {
  await expect(link, where).toBeVisible();
  const box = await link.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  const target = width < 768 ? 44 : 24;
  expect(box?.width, where).toBeGreaterThanOrEqual(target);
  expect(box?.height, where).toBeGreaterThanOrEqual(target);
  expect(await page.evaluate(findReflowProblems, width), where).toEqual([]);
}

async function onGuide(page: Page, lang: Lang, anchor = ''): Promise<void> {
  await page.waitForURL(`${ORIGIN}${at(lang, GUIDE)}${anchor}`);
  await expect(page.locator('.rb-guide-step')).toHaveCount(STEPS.length);
}

test.beforeEach(async ({ page, drives, area, guideDrive }) => {
  test.setTimeout(120_000);
  await putGuide();
  // The profile of the candidate is saved at the time of today, then the clock goes into the window.
  await drives.setClock(new Date().toISOString());
  await area.cand(page, ADDR_PLAIN);
  await drives.setClock(T_GUIDE);
  expect(guideDrive).toBe(GUIDE_DRIVE);
});

test.afterEach(async () => {
  await rm(FOLDER, { recursive: true, force: true });
});

test.describe('R1-150 the links to the advertisement and to the guide after the log-in', () => {
  test('TC-R1-150-13 the list of the advertisements, before and with a draft', async ({
    page,
    apply,
    apps,
  }) => {
    for (const state of ['start', 'draft'] as const) {
      if (state === 'draft') {
        expect((await apply.draft(page, GUIDE_DRIVE)).status()).toBe(201);
        await apps.copy();
      }
      for (const lang of LANGS) {
        for (const view of VIEWS) {
          const where = `${state} ${lang} ${String(view.width)}`;
          await page.setViewportSize(view);
          await page.goto(at(lang, '/drives'));
          const card = page.locator('article').filter({ hasText: 'TESTGUIDE18' });
          const see = linkOf(card, t(lang, 'home.open.see'), NAMES[lang]);
          const guide = linkOf(card, t(lang, 'guide.link'), NAMES[lang]);
          await checkLink(page, see, where);
          await checkLink(page, guide, where);
          await expect(card.locator('.rb-btn-primary'), where).toHaveText(
            `${t(lang, state === 'draft' ? 'applications.action.continue' : 'drives.start')} ${NAMES[lang]}`,
          );
          expect(await axeViolations(page), where).toEqual([]);
          await guide.click();
          await onGuide(page, lang);
          await page.goBack();
          await see.click();
          await page.waitForURL(`${ORIGIN}${at(lang, DRIVE)}`);
        }
      }
    }
  });

  test('TC-R1-150-13 with the largest text the links of a card stay in the page', async ({
    page,
    context,
  }) => {
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    for (const lang of LANGS) {
      for (const view of VIEWS) {
        await page.setViewportSize(view);
        await page.goto(at(lang, '/drives'));
        const card = page.locator('article').filter({ hasText: 'TESTGUIDE18' });
        const guide = linkOf(card, t(lang, 'guide.link'), NAMES[lang]);
        await checkLink(page, guide, `${lang} ${String(view.width)}`);
      }
    }
  });

  test('TC-R1-150-14 the form opens the step of the section in a new tab, and keeps the values', async ({
    page,
    context,
    apply,
  }) => {
    expect((await apply.draft(page, GUIDE_DRIVE)).status()).toBe(201);
    for (const lang of LANGS) {
      for (const view of VIEWS) {
        const where = `${lang} ${String(view.width)}`;
        await page.setViewportSize(view);
        for (const [section, step] of [
          ['personal', 'form-personal'],
          ['papers', 'form-papers'],
          ['uploads', 'photo'],
        ] as const) {
          await page.goto(`${at(lang, DRIVE)}/apply?section=${section}`);
          const height = page.locator('input[name="height_cm"]');
          if (section === 'papers') await height.fill('171');
          const help = page.locator('.rb-sidelinks');
          const how = linkIn(help, `${t(lang, 'nav.how')} (${t(lang, 'side.newTab')})`);
          await checkLink(page, how, `${where} ${section}`);
          await expect(how).toHaveAttribute('rel', 'noopener');
          const opened = context.waitForEvent('page');
          await how.click();
          const tab = await opened;
          await onGuide(tab, lang, `#step-${step}`);
          await expect(tab.locator(`#step-${step}`)).toBeInViewport();
          await tab.close();
          // The form is still open, and the value that is not saved stays.
          expect(new URL(page.url()).search).toBe(`?section=${section}`);
          if (section === 'papers') await expect(height).toHaveValue('171');
        }
        expect(await axeViolations(page), where).toEqual([]);
      }
    }
    // With no guide, the present link stays.
    await rm(FOLDER, { recursive: true, force: true });
    await page.goto(`${DRIVE}/apply?section=papers`);
    const general = linkIn(page.locator('.rb-sidelinks'), 'How to apply');
    await expect(general).toHaveAttribute('href', '/help#how');
    await expect(general).not.toHaveAttribute('target');
  });

  test('TC-R1-150-15 a draft of My applications has the link to the guide', async ({
    page,
    apply,
    apps,
  }) => {
    expect((await apply.draft(page, GUIDE_DRIVE)).status()).toBe(201);
    await apps.copy();
    const card = page.locator('.rb-appcard');
    for (const lang of LANGS) {
      for (const view of VIEWS) {
        const where = `${lang} ${String(view.width)}`;
        await page.setViewportSize(view);
        await page.goto(at(lang, '/applications'));
        await expect(card, where).toHaveCount(1);
        const guide = linkOf(card, t(lang, 'guide.link'), NAMES[lang]);
        await checkLink(page, guide, where);
        await expect(card.locator('.rb-btn-primary'), where).toHaveCount(1);
        expect(await axeViolations(page), where).toEqual([]);
        await guide.click();
        await onGuide(page, lang);
      }
    }
  });

  test('TC-R1-150-16 the menu opens the list of the guides, the same as for a visitor', async ({
    page,
    browser,
  }) => {
    const visitor = await browser.newContext({ baseURL: ORIGIN });
    try {
      for (const who of [page, await visitor.newPage()]) {
        for (const lang of LANGS) {
          for (const view of VIEWS) {
            const where = `${who === page ? 'candidate' : 'visitor'} ${lang} ${String(view.width)}`;
            await who.setViewportSize(view);
            await who.goto(at(lang, '/drives'));
            const header = who.locator('header');
            if (view === V390) {
              await header
                .getByRole('button', { name: t(lang, 'shell.menu'), exact: true })
                .click();
            }
            await linkIn(header.getByRole('navigation'), t(lang, 'nav.how')).click();
            await who.waitForURL(`${ORIGIN}${at(lang, '/help#how')}`);
            const links = who.locator('main a[href*="/how-to-apply"]');
            await expect(links, where).toHaveText([t(lang, 'guide.for', { name: NAMES[lang] })]);
            await checkLink(who, links, where);
            await expect(who.locator('#how'), where).toBeInViewport();
            expect(await axeViolations(who), where).toEqual([]);
            await links.click();
            await onGuide(who, lang);
          }
        }
      }
      // With no guide, the page has only the general text.
      await rm(FOLDER, { recursive: true, force: true });
      await page.goto('/help#how');
      await expect(page.locator('#how')).toBeVisible();
      await expect(page.locator('main a[href*="/how-to-apply"]')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'How to apply, with pictures' })).toHaveCount(
        0,
      );
    } finally {
      await visitor.close();
    }
  });
});
