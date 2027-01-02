// The condensed documents step (R1-97 Task C4): the 2-column picture cards, the card of the document
// table with each state of a row, the parts of the legacy content, and the 4 file sizes at the
// limits. The accounts, the pictures and the documents are synthetic.
import { J } from '@prb/files/test-support';
import { t } from '@prb/ui';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { V320, V375, axeViolations, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { boxOf, cutTexts } from './layout-world';
import { UD, card, declarationBox, docsDraft } from './legacy-world';
import { DOCS, FILES_ORIGIN, P7, T_DOCS, expect, pdfFile, test } from './upload-world';

const V1366 = { width: 1366, height: 768 };
const SERVICE = { service_group: 'N', nco: false, msp: false };
const ADMIT = 'Madhyamik admit card';
const CASTE = 'Caste certificate';
const MSP = 'MSP certificate';
const EXSM = 'Ex-serviceman discharge certificate';
const MIN = 100 * 1024;
const MAX = 300 * 1024;
const TEXTS =
  'h2, h3, .rb-chip, .rb-choice span, .rb-upload-card li, .rb-upload-card p:not(.rb-sr), .rb-btn, .rb-doctable caption, .rb-doctable tbody :is(th, td)';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function row(page: Page, label: string): Locator {
  return main(page)
    .locator('table.rb-doctable tbody tr')
    .filter({ has: page.getByRole('rowheader', { name: label, exact: true }) });
}

function status(page: Page, label: string): Locator {
  return row(page, label).locator('td').nth(2);
}

async function choose(page: Page, label: string, bytes: number, name: string): Promise<void> {
  await row(page, label).locator('input[type="file"]').setInputFiles(pdfFile(bytes, name));
}

async function open(page: Page, lang: 'en' | 'bn' = 'en'): Promise<void> {
  await page.goto(lang === 'bn' ? `/bn${UD}` : UD);
  await expect(card(page, 'photo', lang)).toBeVisible();
  await page.waitForLoadState('networkidle');
}

/** The numbers with a unit that are on 2 lines (`100 KB`, `138 × 177 pixels`, `9.2 cm × 2.4 cm`). */
async function brokenUnits(page: Page): Promise<string[]> {
  return main(page).evaluate((root) => {
    const broken: string[] = [];
    const unit = /[0-9০-৯.]+(?: (?:cm|সেমি))?(?: × [0-9০-৯.]+)? (?:KB|কেবি|pixels|পিক্সেল|cm|সেমি)/g;
    for (const element of Array.from(root.querySelectorAll('.rb-doctable td, .rb-notice p'))) {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
        nodes.push(node as Text);
      const at = (offset: number): [Text, number] => {
        let left = offset;
        for (const node of nodes) {
          if (left <= node.length) return [node, left];
          left -= node.length;
        }
        throw new Error('no text');
      };
      const text = nodes.map((node) => node.data).join('');
      for (const match of text.matchAll(unit)) {
        const range = document.createRange();
        range.setStart(...at(match.index));
        range.setEnd(...at(match.index + match[0].length));
        const lines = new Set(
          Array.from(range.getClientRects())
            .filter((box) => box.width > 1)
            .map((box) => Math.round(box.bottom)),
        );
        if (lines.size > 1) broken.push(match[0]);
      }
    }
    return broken;
  });
}

/** The colours of the edge and of the ground of a dashed box, and its line. */
async function edgeOf(box: Locator): Promise<{ line: string; colour: string; ground: string }> {
  return box.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      line: `${style.borderTopWidth} ${style.borderTopStyle}`,
      colour: style.borderTopColor,
      ground: style.backgroundColor,
    };
  });
}

test.describe('the condensed documents step', () => {
  test.beforeEach(async ({ page, drives }) => {
    test.setTimeout(120_000);
    await drives.setClock(T_DOCS);
    await page.setViewportSize(V1366);
  });

  test('TC-R1-97-69 each picture and document with its limits, reason and state', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    await docsDraft(page, drives, apply, upload, P7, SERVICE);
    const signed = await upload.apiUpload(page, 'signature', J(350, 90, 15360), DOCS);
    expect(signed.status()).toBe(200);
    await open(page);
    await choose(page, CASTE, 200 * 1024, 'caste.pdf');
    await expect(status(page, CASTE)).toContainText('Uploaded', { timeout: 30_000 });
    await open(page);

    // The parts of the legacy content.
    await expect(main(page).locator('.rb-stepcard-body > .rb-notice-danger')).toHaveText(
      t('en', 'upload.warning.recentPhoto'),
    );
    for (const kind of ['photo', 'signature'] as const) {
      const box = card(page, kind);
      await expect(box.locator('.rb-chip')).toHaveCount(4);
      await expect(box.getByRole('button', { name: 'See the rules and samples' })).toBeVisible();
      await expect(declarationBox(page, kind)).toBeDisabled();
      await expect(box.locator('details')).toHaveAttribute('open', '');
      await expect(box.locator('.rb-notice-warning strong')).toHaveText('Caution:');
    }
    await expect(card(page, 'photo').locator('details li')).toHaveCount(9);
    await expect(card(page, 'photo').locator('label.rb-btn')).toHaveText('Choose photo');
    await expect(card(page, 'signature').locator('label.rb-btn')).toHaveText('Replace signature');
    await expect(card(page, 'signature').locator('.rb-upload-namecheck')).toContainText(
      'Applicant name: ',
    );

    // The documents: the reason, the limits, the state and the action.
    const cells = (label: string): Locator => row(page, label).locator('td');
    await expect(cells(ADMIT)).toHaveText([
      'Needed for every applicant',
      'PDF, 100 KB to 300 KB The PDF must open without a password.',
      'Not uploaded',
      'Choose file',
    ]);
    await expect(cells(CASTE).nth(0)).toHaveText('Category is OBC, SC or ST');
    await expect(status(page, CASTE)).toContainText('Caste certificate.pdf, 200 KB');
    await expect(row(page, CASTE).locator('button.rb-btn')).toHaveText(
      'Download Caste certificate',
    );
    await expect(row(page, CASTE).locator('label.rb-btn')).toHaveText('Replace Caste certificate');
    await expect(cells(MSP)).toHaveText([
      'Military service is Yes',
      'PDF, 100 KB to 300 KB',
      'Not needed',
      '',
    ]);
    await expect(cells(EXSM).nth(1)).toHaveText('PDF or JPEG, 50 KB to 500 KB');
    // Owner answer Q15 a: no count of the files.
    await expect(main(page).getByText(/\d of \d uploaded/)).toHaveCount(0);

    // The missing picture and the missing document have the dashed box, 3:1 or more.
    const missing = [card(page, 'photo').locator('.rb-upload'), row(page, ADMIT)];
    for (const theme of ['light', 'dark'] as const) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      await open(page);
      for (const box of missing) {
        const edge = await edgeOf(box);
        expect(edge.line, theme).toBe('2px dashed');
        expect(contrastRatio(edge.colour, edge.ground), theme).toBeGreaterThanOrEqual(3);
      }
      expect((await edgeOf(row(page, CASTE))).line, theme).not.toContain('dashed');
      expect((await edgeOf(row(page, MSP))).line, theme).not.toContain('dashed');
    }
  });

  test('TC-R1-97-69 (states) a document that uploads, and a document that failed', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await docsDraft(page, drives, apply, upload, P7, SERVICE);
    await open(page);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`${FILES_ORIGIN}/**`, async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      await held;
      await route.abort();
    });
    await choose(page, ADMIT, 200 * 1024, 'admit.pdf');
    const bar = row(page, ADMIT).getByRole('progressbar', { name: `Uploading ${ADMIT}` });
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((one: HTMLProgressElement) => [one.max, one.value])).toEqual([
      100,
      expect.any(Number),
    ]);
    await expect(status(page, ADMIT)).toContainText(/admit\.pdf, 200 KB\. Uploading \d+%/);
    expect((await edgeOf(row(page, ADMIT))).line).not.toContain('dashed');
    release();
    await expect(status(page, ADMIT).locator('.rb-error-msg')).toHaveText(
      'The upload stopped. Check your connection and try again.',
      { timeout: 30_000 },
    );
    await expect(
      row(page, ADMIT).getByRole('button', { name: `Try again: ${ADMIT}`, exact: true }),
    ).toBeVisible();
    await expect(row(page, ADMIT).locator('label.rb-btn')).toHaveText('Choose file');
  });

  test('TC-R1-97-69 (look) 2 columns in a picture card and 1 low row for a document', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    await docsDraft(page, drives, apply, upload, P7, SERVICE);
    await upload.apiUpload(page, 'signature', J(350, 90, 15360), DOCS);
    await open(page);
    await choose(page, CASTE, 200 * 1024, 'caste.pdf');
    await expect(status(page, CASTE)).toContainText('Uploaded', { timeout: 30_000 });
    for (const lang of ['en', 'bn'] as const) {
      for (const width of [1366, 1024]) {
        const label = `${lang} ${String(width)}`;
        await page.setViewportSize({ width, height: 768 });
        await open(page, lang);
        for (const kind of ['photo', 'signature'] as const) {
          const box = card(page, kind, lang);
          const field = await boxOf(box.locator('.rb-upload'));
          const rules = await boxOf(box.locator('details'));
          const caution = await boxOf(box.locator('.rb-notice-warning'));
          const title = await boxOf(box.locator('h3'));
          const chips = await boxOf(box.locator('.rb-chips'));
          expect(rules.left, `${label} ${kind} rules`).toBeGreaterThan(field.right);
          expect(caution.left, `${label} ${kind} caution`).toBeGreaterThan(field.right);
          expect(chips.left, `${label} ${kind} chips`).toBeGreaterThan(title.right);
          expect(chips.top, `${label} ${kind} chips`).toBeLessThan(title.bottom);
          const { height } = await boxOf(box);
          expect(height, `${label} ${kind} height`).toBeLessThan(kind === 'photo' ? 480 : 420);
        }
        const name = await boxOf(card(page, 'signature', lang).locator('.rb-upload-namecheck'));
        const picture = await boxOf(card(page, 'signature', lang).locator('.rb-upload'));
        expect(name.left, `${label} name`).toBeGreaterThan(picture.right);
        expect(name.top, `${label} name`).toBeLessThan(picture.bottom);
        // A document with no file: the state is on 1 line and the row is low.
        const missing = main(page).locator('.rb-doctable tr[data-state="missing"]').first();
        const { height } = await boxOf(missing);
        expect(height, `${label} row`).toBeLessThanOrEqual(60);
        expect(await brokenUnits(page), label).toEqual([]);
        expect(await cutTexts(page, TEXTS), label).toEqual([]);
      }
    }

    // A tablet: the button of the signature is inside its field.
    for (const lang of ['en', 'bn'] as const) {
      await page.setViewportSize({ width: 768, height: 1024 });
      await open(page, lang);
      const box = card(page, 'signature', lang);
      const button = await boxOf(box.locator('label.rb-btn'));
      const field = await boxOf(box.locator('.rb-upload'));
      expect(button.right, `${lang} 768 button`).toBeLessThan(field.right);
      expect(await brokenUnits(page), `${lang} 768`).toEqual([]);
      expect(await cutTexts(page, TEXTS), `${lang} 768`).toEqual([]);
    }

    // A phone: the name of a column is beside a short value.
    for (const { viewport, size } of [
      { viewport: V375, size: '100' as const },
      { viewport: V320, size: '120' as const },
    ]) {
      await setDisplayCookies(context, { size }, ORIGIN);
      await page.setViewportSize(viewport);
      for (const lang of ['en', 'bn'] as const) {
        const label = `${lang} ${String(viewport.width)} ${size}`;
        await open(page, lang);
        expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
        expect(await brokenUnits(page), label).toEqual([]);
        expect(await cutTexts(page, TEXTS), label).toEqual([]);
        const low = await main(page)
          .locator('.rb-stepcard :is(button, label.rb-btn, label.rb-choice, summary)')
          .evaluateAll((all) =>
            all
              .filter((one) => one.getBoundingClientRect().height < 43.5)
              .map((one) => one.textContent),
          );
        expect(low, `${label} targets`).toEqual([]);
        if (size !== '100') continue;
        const { height } = await boxOf(main(page).locator('.rb-doctable tbody tr').nth(2));
        // Before R1-97 it was 200 px. A label can have 2 lines (the fonts of the CI are wider).
        expect(height, `${label} a document that is not needed`).toBeLessThan(190);
        expect(await axeViolations(page), label).toEqual([]);
      }
    }
  });

  test('TC-R1-97-70 the 4 file sizes at the limits, a replace and a leave during an upload', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await docsDraft(page, drives, apply, upload, P7, SERVICE);
    await open(page);
    const LIMITS = `The ${ADMIT} must be 100 KB to 300 KB.`;
    await choose(page, ADMIT, MIN - 1, 'low.pdf');
    await expect(status(page, ADMIT)).toHaveText(`${LIMITS} Your file is 99.9 KB.`);
    await choose(page, ADMIT, MAX + 1, 'high.pdf');
    await expect(status(page, ADMIT)).toHaveText(`${LIMITS} Your file is 300.1 KB.`);
    expect(await upload.fileRows(DOCS)).toHaveLength(0);
    await choose(page, ADMIT, MIN, 'least.pdf');
    await expect(status(page, ADMIT)).toContainText('least.pdf, 100 KB', { timeout: 30_000 });
    await expect(status(page, ADMIT)).toContainText('Uploaded');
    // Replace: the new file is the file of the document.
    await choose(page, ADMIT, MAX, 'most.pdf');
    await expect(status(page, ADMIT)).toContainText('most.pdf, 300 KB', { timeout: 30_000 });
    await expect(status(page, ADMIT)).toContainText('Uploaded');
    await open(page);
    await expect(status(page, ADMIT)).toContainText(`${ADMIT}.pdf, 300 KB`);

    // 1 primary button; the button that chooses a file is not primary.
    await expect(main(page).locator('.rb-btn-primary')).toHaveText(['Save and continue']);
    for (const button of await main(page).locator('label.rb-btn').all())
      await expect(button).toHaveClass(/\brb-btn-secondary\b/);

    // A leave during an upload: the document has no file after it.
    await page.route(`${FILES_ORIGIN}/**`, async (route) => {
      // The request stays open until the page goes away.
      if (route.request().method() !== 'PUT') await route.fallback();
    });
    await choose(page, CASTE, MIN, 'caste.pdf');
    await expect(
      row(page, CASTE).getByRole('progressbar', { name: `Uploading ${CASTE}` }),
    ).toBeVisible();
    await open(page);
    await expect(status(page, CASTE)).toHaveText('Not uploaded');
    await expect(status(page, ADMIT)).toContainText('Uploaded');
  });
});
