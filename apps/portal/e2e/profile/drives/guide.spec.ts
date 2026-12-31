// R1-144 in the browser: the guide script makes the guide of the invented drive t_guide_2018 in the
// services of the e2e tests (RUN), and the page "How to apply" shows it. The tests use the files of
// the first test, so they run in this order.
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { parseDriveFile, type DriveFile } from '../../../guide/drive-file';
import { makeGuide } from '../../../guide/make-guide';
import { GUIDE_FILE, guideFiles, parseGuide, type Guide } from '../../../lib/guide-format';
import { codeFor } from '../../account/support';
import { E2E_GUIDES_DIR } from '../../guides-dir';
import {
  axeViolations,
  collectCspMessages,
  setDisplayCookies,
  THEMES,
  V1280,
  V390,
} from '../../helpers';
import { ORIGIN } from '../world';
import { expect, GUIDE_DRIVE, GUIDE_PAGE, test } from './guide-world';
import { draftPdfMode, makeDraftPdfs, makePdf } from './pdf-world';

const FOLDER = join(E2E_GUIDES_DIR, GUIDE_DRIVE);
const MOBILE = '9876500144';
const DRIVE_FILE = new URL('../../../guide/drives/t_guide_2018.json', import.meta.url);

async function driveFile(): Promise<DriveFile> {
  const read = parseDriveFile(JSON.parse(await readFile(DRIVE_FILE, 'utf8')));
  if (!read.ok) throw new Error(read.message);
  return read.file;
}

async function guideOfRun(): Promise<Guide> {
  const guide = parseGuide(JSON.parse(await readFile(join(FOLDER, GUIDE_FILE), 'utf8')));
  if (guide === null) throw new Error('RUN has no correct guide');
  return guide;
}

/** The first step with 3 or more fields. */
async function longStep(page: Page): Promise<{ step: Locator; labels: string[] }> {
  const found = (await guideOfRun()).steps.find(({ fields }) => fields.length >= 3);
  if (found === undefined) throw new Error('no step with 3 fields');
  return {
    step: page.locator(`#step-${found.id}`),
    labels: found.fields.map(({ label }) => label.en),
  };
}

const marked = (step: Locator): Locator =>
  step.locator('.rb-guide-fields > li[aria-current="step"]');

test.describe.configure({ mode: 'serial' });
test.afterAll(() => draftPdfMode('off'));
// Each test needs the published drive and its clock, also when it does not name the fixture.
test.beforeEach(({ guideDrive }) => {
  expect(guideDrive).toBe(GUIDE_DRIVE);
});

test.describe('R1-144 the guide of a drive', () => {
  test('TC-R1-144-18, TC-R1-151-13, TC-R1-152-61, TC-R1-153-90 the script makes each screen from the sign-up to the PDF', async ({
    browser,
    world,
    guideDrive,
  }) => {
    test.setTimeout(300_000);
    await rm(FOLDER, { recursive: true, force: true });
    const codes: string[] = [];
    const lines: string[] = [];
    let before = 0;
    await draftPdfMode('fallback');
    const guide = await makeGuide({
      browser,
      baseUrl: ORIGIN,
      drive: await driveFile(),
      out: E2E_GUIDES_DIR,
      mobile: MOBILE,
      beforeCode: async () => {
        before = (await world.messages()).length;
      },
      codeFor: async (to) => {
        // TC-R1-151-13: the picture was made now. It shows the button and the 6 empty boxes.
        const pages = browser.contexts().flatMap((context) => context.pages());
        const signUp = pages.find((item) => new URL(item.url()).pathname === '/sign-up');
        if (signUp === undefined) throw new Error('no sign-up page');
        const show = signUp.getByRole('button', { name: 'Show OTP', exact: true });
        await expect(show).toBeVisible();
        await expect(show).toHaveAttribute('aria-pressed', 'false');
        for (const box of await signUp.locator('.rb-otp input').all()) {
          await expect(box).toHaveValue('');
        }
        const code = await codeFor(world, to, before);
        codes.push(code);
        return code;
      },
      afterDraft: async () => {
        expect(await makeDraftPdfs(guideDrive)).toBe(1);
      },
      afterSubmit: () => makePdf(MOBILE, guideDrive),
      log: (line) => {
        lines.push(line);
      },
    });

    expect(await guideOfRun()).toEqual(guide);
    expect(guide).toMatchObject({ driveCode: GUIDE_DRIVE, configVersion: 1 });
    const ids = guide.steps.map(({ id }) => id);
    expect(ids.length).toBeGreaterThanOrEqual(15);
    expect(ids[0]).toBe('sign-up');
    expect(ids.at(-1)).toBe('pdf');
    for (const id of [
      'mobile-code',
      'password',
      'profile-personal',
      'profile-preview',
      'advertisement',
      'form-personal',
      'form-papers',
      'photo',
      'signature',
      'documents',
      'document-preview',
      'preview',
      'draft-pdf',
      'submitted',
    ]) {
      expect(ids).toContain(id);
    }

    // 2 pictures for each screen, WebP and small. No other file is in the folder.
    const files = guideFiles(guide);
    expect(files).toHaveLength(ids.length * 2);
    expect((await readdir(FOLDER)).sort()).toEqual([...files, GUIDE_FILE].sort());
    for (const file of files) {
      expect((await stat(join(FOLDER, file))).size, file).toBeLessThanOrEqual(200 * 1024);
      const bytes = await readFile(join(FOLDER, file));
      expect(bytes.subarray(8, 12).toString('latin1'), file).toBe('WEBP');
    }

    // TC-R1-153-90: the details are on the upload page and not on a page of the form.
    expect(ids).not.toContain('form-certificate');
    const documents = guide.steps.filter(({ id }) => id.startsWith('documents'));
    const shown = documents.flatMap(({ fields }) => fields).map(({ id }) => id);
    for (const id of ['certificate_no', 'certificate_date', 'certificate_authority']) {
      expect(shown).toContain(id);
    }
    const draft = guide.steps.find(({ id }) => id === 'draft-pdf');
    expect(draft?.fields.map(({ id }) => id)).toEqual(['open', 'rb-draft-tick']);

    // The label and the help text of the drive data, and the sentence of the drive file.
    const papers = guide.steps.find(({ id }) => id === 'form-papers');
    expect(papers?.title.en).toBe('Height and pass');
    expect(papers?.fields.find(({ id }) => id === 'height_cm')).toMatchObject({
      label: { en: 'Height in cm' },
      // R1-157: the page also shows the limits of a number.
      help: { en: 'Without shoes. From 100 to 250.' },
    });
    // TC-R1-152-61: the year of the profile is a value of the page, not a field to fill.
    expect(guide.steps.flatMap(({ fields }) => fields).map(({ id }) => id)).not.toContain(
      'class_x_year',
    );
    expect(lines.join('\n')).not.toMatch(/no page asked for/);
    const change = guide.steps.find(({ id }) => id === 'profile-preview');
    expect(change?.fields.map(({ label }) => label.en)).toEqual(['My details are correct']);
    const bengali = guide.steps.flatMap(({ fields }) => fields).find(({ id }) => id === 'bengali');
    expect(bengali?.label.en).toBe('Can read and write Bengali');
    expect(bengali?.note?.en).toContain('hill area');
    expect(guide.steps.every(({ fields }) => fields.length <= 8)).toBe(true);
    // The screen of each field has a mark in the 2 pictures.
    for (const { id, fields } of guide.steps) {
      for (const field of fields) expect(field.boxes.phone, `${id} ${field.id}`).toBeDefined();
    }

    // No secret and no path of this computer.
    const written = `${JSON.stringify(guide)}\n${lines.join('\n')}`;
    expect(codes).toHaveLength(2);
    for (const secret of [...codes, 'Guide-', E2E_GUIDES_DIR, '/home/', 'General']) {
      expect(written).not.toContain(secret);
    }
  });

  test('TC-R1-144-19 the page shows each picture with its marks on the fields', async ({
    page,
    guideDrive,
  }) => {
    test.setTimeout(120_000);
    const guide = await guideOfRun();
    await page.goto(`/drives/${guideDrive}`);
    await page.getByRole('main').getByRole('link', { name: 'How to apply, with pictures' }).click();
    await page.waitForURL(`**${GUIDE_PAGE}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('How to apply');
    await expect(page.locator('.rb-guide-step')).toHaveCount(guide.steps.length);

    for (const { id, title, shots, fields } of guide.steps) {
      const step = page.locator(`#step-${id}`);
      await step.scrollIntoViewIfNeeded();
      await expect(step.getByRole('heading', { level: 2 })).toContainText(title.en);
      const picture = step.locator('.rb-guide-desktop img');
      await expect
        .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth), { message: id })
        .toBe(shots.desktop.width);
      const image = await picture.boundingBox();
      if (image === null) throw new Error(`${id}: no picture`);
      const scale = image.width / shots.desktop.width;
      const rects = step.locator('.rb-guide-desktop .rb-guide-marks rect');
      await expect(rects).toHaveCount(fields.length);
      for (const [index, field] of fields.entries()) {
        const place = await rects.nth(index).evaluate((node) => {
          const { x, y } = (node as SVGRectElement).getBBox();
          const matrix = (node as SVGRectElement).getScreenCTM();
          return new DOMPoint(x, y).matrixTransform(matrix ?? undefined).toJSON() as {
            x: number;
            y: number;
          };
        });
        const now = await picture.boundingBox();
        if (now === null) throw new Error(`${id}: no picture`);
        expect(Math.abs(place.x - (now.x + field.boxes.desktop.x * scale)), id).toBeLessThan(2);
        expect(Math.abs(place.y - (now.y + field.boxes.desktop.y * scale)), id).toBeLessThan(2);
      }
    }

    // The Bengali route shows the English guide with a note.
    await page.goto(`/bn${GUIDE_PAGE}`);
    await expect(page.locator('.rb-guide-step')).toHaveCount(guide.steps.length);
    await expect(page.locator('.rb-guide-step h2 [lang="en"]').first()).toBeVisible();
  });

  test('TC-R1-144-20 the step in view plays, and the buttons work with the keyboard', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(V1280);
    await page.goto(GUIDE_PAGE);
    const { step, labels } = await longStep(page);
    const screen = step.locator('.rb-guide-screen');
    await screen.evaluate((node) => {
      node.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await expect(marked(step)).toContainText(labels[0] ?? '');
    // The pointer comes to the marked field.
    const pointer = step.locator('.rb-guide-desktop .rb-guide-pointer');
    const onField = (): Promise<boolean> =>
      step.locator('.rb-guide-desktop').evaluate((shot) => {
        const field = shot.querySelector('.rb-guide-marked rect')?.getBoundingClientRect();
        const matrix = shot.querySelector<SVGGElement>('.rb-guide-pointer')?.getScreenCTM();
        if (field === undefined || matrix == null) return false;
        return (
          matrix.e >= field.left &&
          matrix.e <= field.right &&
          matrix.f >= field.top &&
          matrix.f <= field.bottom
        );
      });
    await expect(pointer).toHaveCount(1);
    await expect.poll(onField).toBe(true);
    // The next field comes with no action of the visitor.
    await expect(marked(step)).toContainText(labels[1] ?? '', { timeout: 20_000 });
    await expect.poll(onField).toBe(true);

    // Pause with the keyboard: nothing goes on.
    const pause = step.getByRole('button', { name: 'Pause' });
    await pause.focus();
    await page.keyboard.press('Enter');
    await expect(step.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    const stopped = await marked(step).innerText();
    await page.waitForTimeout(9_000);
    expect(await marked(step).innerText()).toBe(stopped);

    // Previous with the keyboard, Next with the mouse.
    await step.getByRole('button', { name: 'Previous' }).focus();
    await page.keyboard.press('Space');
    await expect(marked(step)).toContainText(labels[0] ?? '');
    await expect.poll(onField).toBe(true);
    await step.getByRole('button', { name: 'Next' }).click();
    await expect(marked(step)).toContainText(labels[1] ?? '');

    // Play with the keyboard: it goes on, and Pause comes back. Then Play with the mouse.
    const play = step.getByRole('button', { name: 'Play', exact: true });
    await play.focus();
    await page.keyboard.press('Enter');
    await expect(pause).toBeVisible();
    await expect(marked(step)).toContainText(labels[2] ?? '', { timeout: 20_000 });
    await pause.click();
    await play.click();
    await expect(pause).toBeVisible();
    await pause.click();

    // The pause stays for the next screens.
    const last = page
      .locator('.rb-guide-step')
      .filter({ has: page.locator('.rb-guide-bar') })
      .last();
    await last.locator('.rb-guide-screen').evaluate((node) => {
      node.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await expect(last.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  test('TC-R1-144-21 reduced motion and no JavaScript show the complete guide', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const guide = await guideOfRun();
    const fieldCount = guide.steps.reduce((sum, { fields }) => sum + fields.length, 0);

    const still = await browser.newContext({ baseURL: ORIGIN, reducedMotion: 'reduce' });
    try {
      const page = await still.newPage();
      await page.goto(GUIDE_PAGE);
      const { step, labels } = await longStep(page);
      await expect(step.locator('.rb-guide-buttons')).toBeVisible();
      await expect(page.locator('.rb-guide-pointer')).toHaveCount(0);
      await expect(page.locator('.rb-guide-fields > li')).toHaveCount(fieldCount);
      await expect(page.locator('.rb-guide-playing')).toHaveCount(0);
      await expect(marked(step)).toHaveCount(0);
      await step.getByRole('button', { name: 'Next' }).click();
      await expect(marked(step)).toContainText(labels[1] ?? '');
      await expect(page.locator('.rb-guide-pointer')).toHaveCount(0);
    } finally {
      await still.close();
    }

    const plain = await browser.newContext({ baseURL: ORIGIN, javaScriptEnabled: false });
    try {
      const page = await plain.newPage();
      await page.goto(GUIDE_PAGE);
      await expect(page.locator('.rb-guide-step')).toHaveCount(guide.steps.length);
      await expect(page.locator('.rb-guide-fields > li')).toHaveCount(fieldCount);
      await expect(page.locator('.rb-guide-step button')).toHaveCount(0);
      await expect(page.locator('.rb-guide-desktop .rb-guide-marks rect')).toHaveCount(fieldCount);
      const first = guide.steps[0]?.fields[0];
      await expect(page.locator('.rb-guide-fields > li').first()).toContainText(
        first?.action.en ?? 'no field',
      );
    } finally {
      await plain.close();
    }
  });

  for (const theme of THEMES) {
    test(`TC-R1-144-22 the page is correct at 1280 px and 390 px: ${theme}`, async ({
      page,
      context,
    }) => {
      test.setTimeout(120_000);
      const csp = collectCspMessages(page);
      await setDisplayCookies(context, { theme }, ORIGIN);
      for (const view of [V1280, V390]) {
        await page.setViewportSize(view);
        await page.goto(GUIDE_PAGE);
        const { step } = await longStep(page);
        await step.locator('.rb-guide-screen').evaluate((node) => {
          node.scrollIntoView({ block: 'center', behavior: 'instant' });
        });
        await expect(step.locator('.rb-guide-buttons')).toBeVisible();
        const set = view.width === V390.width ? 'phone' : 'desktop';
        const other = set === 'phone' ? 'desktop' : 'phone';
        await expect(step.locator(`.rb-guide-${set}`)).toBeVisible();
        await expect(step.locator(`.rb-guide-${other}`)).toBeHidden();
        const where = `${theme} ${String(view.width)}`;
        expect(await axeViolations(page), where).toEqual([]);
        expect(await page.evaluate(findReflowProblems, view.width), where).toEqual([]);
      }
      expect(csp).toEqual([]);
    });
  }
});
