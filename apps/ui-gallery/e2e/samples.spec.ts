// The 4 sample illustrations of the rules window in a real Chromium (R1-60 Task 4, revamp design
// §8.8): each fixture in the 3 themes and the 2 languages, axe, and the theme colours of the frames
// and the cross marks with a contrast of 3:1 or more (WCAG 1.4.11).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio, parseCssColor } from '@prb/ui/testing';
import { expect, test } from '@playwright/test';
import { open, runAxe, THEMES, V1280 } from './helpers.js';

test.describe.configure({ mode: 'parallel' });

/** The fixture names of the samples (P22). */
const SAMPLES = [
  'sample-photo-correct',
  'sample-photo-mistakes',
  'sample-signature-correct',
  'sample-signature-wrong',
] as const;

const SAMPLE_DIR = join(import.meta.dirname, '../../../packages/ui/src/content/samples');

/** The computed colours of each frame, cross and disc, and the theme tokens on the svg. */
function readColours() {
  const svg = document.querySelector('main svg.rb-sample');
  if (svg === null) throw new Error('no svg.rb-sample');
  const style = getComputedStyle(svg);
  const frames = Array.from(svg.querySelectorAll('.rb-sample-frame')).map((frame) => {
    const computed = getComputedStyle(frame);
    return { stroke: computed.stroke, fill: computed.fill };
  });
  const marks = Array.from(svg.querySelectorAll('.rb-sample-mark')).map((mark) => {
    const cross = mark.querySelector('.rb-sample-cross');
    const ground = mark.querySelector('.rb-sample-markground');
    return {
      stroke: cross === null ? '' : getComputedStyle(cross).stroke,
      ground: ground === null ? '' : getComputedStyle(ground).fill,
    };
  });
  return {
    lineStrong: style.getPropertyValue('--line-strong').trim(),
    danger: style.getPropertyValue('--danger').trim(),
    surface: style.getPropertyValue('--surface').trim(),
    frames,
    marks,
  };
}

for (const fixture of SAMPLES) {
  test(`TC-R1-60-60 ${fixture} in the 3 themes`, async ({ page }) => {
    // 6 page opens and 6 axe runs (lead review).
    test.setTimeout(90_000);
    await page.setViewportSize(V1280);
    for (const lang of ['en', 'bn'] as const) {
      for (const theme of THEMES) {
        const label = `${fixture} ${lang} ${theme}`;
        await open(page, fixture, { lang, theme });
        const img = page.getByRole('main').locator('svg[role="img"]');
        await expect(img, label).toHaveCount(1);
        await expect(img, label).toBeVisible();
        const violations = (await runAxe(page)).violations.map(
          (violation) =>
            `${violation.id} (${violation.nodes.map((node) => node.target.join(' ')).join(', ')})`,
        );
        expect(violations, label).toEqual([]);

        const colours = await page.evaluate(readColours);
        expect(colours.frames.length, label).toBeGreaterThan(0);
        for (const frame of colours.frames) {
          expect(parseCssColor(frame.stroke), label).toEqual(parseCssColor(colours.lineStrong));
          expect(parseCssColor(frame.fill), label).toEqual(parseCssColor(colours.surface));
          expect(contrastRatio(frame.stroke, frame.fill), label).toBeGreaterThanOrEqual(3);
        }
        const crosses = fixture.includes('correct') ? 0 : fixture.includes('photo') ? 4 : 2;
        expect(colours.marks, label).toHaveLength(crosses);
        for (const mark of colours.marks) {
          expect(parseCssColor(mark.stroke), label).toEqual(parseCssColor(colours.danger));
          expect(parseCssColor(mark.ground), label).toEqual(parseCssColor(colours.surface));
          expect(contrastRatio(mark.stroke, mark.ground), label).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
}

test('TC-R1-60-60 no fixed colour on a frame or a cross mark in the source', () => {
  const files = readdirSync(SAMPLE_DIR).filter((name) => /\.tsx?$/.test(name));
  expect(files).toEqual(
    expect.arrayContaining([
      'SamplePhotoCorrect.tsx',
      'SamplePhotoMistakes.tsx',
      'SampleSignatureCorrect.tsx',
      'SampleSignatureWrong.tsx',
    ]),
  );
  const found: string[] = [];
  for (const name of files) {
    const lines = readFileSync(join(SAMPLE_DIR, name), 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (/rb-sample-(frame|cross|markground)/.test(line) && /#[0-9a-f]{3,8}\b/i.test(line)) {
        found.push(`${name}:${String(index + 1)}: ${line.trim()}`);
      }
    });
  }
  expect(found).toEqual([]);
});
