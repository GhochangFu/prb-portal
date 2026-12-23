// R1-97 (Task C4): the numbers with their units in the texts of the documents step.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KeepUnits } from '../../src/form/KeepUnits.js';

const html = (text: string): string => renderToStaticMarkup(createElement(KeepUnits, { text }));
const kept = (text: string): string[] =>
  [...html(text).matchAll(/<span class="rb-keep">([^<]*)<\/span>/g)].map((match) => match[1] ?? '');

describe('KeepUnits', () => {
  it('TC-R1-97-69 (unit) a number and its unit are 1 part, and the text does not change', () => {
    const cases: readonly [string, readonly string[]][] = [
      ['PDF or JPEG, 50 KB to 500 KB', ['50 KB', '500 KB']],
      ['PDF, ১০০ কেবি থেকে ৩০০ কেবি', ['১০০ কেবি', '৩০০ কেবি']],
      ['Your file is 99.9 KB.', ['99.9 KB.']],
      [
        'Keep the proportion: 138 × 177 pixels, or 3.5 cm × 4.5 cm.',
        ['138 × 177 pixels,', '3.5 cm × 4.5 cm.'],
      ],
      ['অথবা ৩.৫ সেমি × ৪.৫ সেমি।', ['৩.৫ সেমি × ৪.৫ সেমি।']],
      ['It fits inside the white box. If it does not, scan it again.', []],
      // The name of a file of the candidate can break; only the size stays on 1 line.
      ['Class 10 MadhyamikAdmitCardScannedCopy.pdf, 120 KB', ['120 KB']],
      ['ক্লাস ১০ মাধ্যমিকপ্রবেশপত্র.pdf, আকার ১২০ কেবি', ['১২০ কেবি']],
      ['Scan 3 cmyk.pdf, 1.5 MB', ['1.5 MB']],
      ['Choose a JPEG or PNG image.', []],
      ['', []],
    ];
    for (const [text, parts] of cases) {
      expect(kept(text), text).toEqual(parts);
      expect(html(text).replace(/<[^>]*>/g, ''), text).toBe(text);
    }
  });
});
