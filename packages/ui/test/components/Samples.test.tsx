// @vitest-environment jsdom
// The 4 sample illustrations of the rules window (R1-60 Task 4, revamp design §8.8): inline SVG
// with no raster and no link, the content of each sample, the text alternatives, and no log.
import { cleanup, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SamplePhotoCorrect,
  SamplePhotoMistakes,
  SampleSignatureCorrect,
  SampleSignatureWrong,
} from '../../src/content/samples/index.js';
import { type Lang, type MessageKey, t } from '../../src/text/i18n.js';
import { all, one, renderDom, text } from '../support/form-dom.js';

afterEach(cleanup);

const LANGS: readonly Lang[] = ['en', 'bn'];

const SAMPLES: readonly {
  name: 'photoCorrect' | 'photoMistakes' | 'signatureCorrect' | 'signatureWrong';
  Component: (props: { lang: Lang }) => ReactElement;
}[] = [
  { name: 'photoCorrect', Component: SamplePhotoCorrect },
  { name: 'photoMistakes', Component: SamplePhotoMistakes },
  { name: 'signatureCorrect', Component: SampleSignatureCorrect },
  { name: 'signatureWrong', Component: SampleSignatureWrong },
];

/** The svg root of a sample. */
function svgOf(element: ReactElement): { html: string; svg: SVGSVGElement } {
  const { html, root } = renderDom(element);
  return { html, svg: one(root, 'svg', SVGSVGElement) };
}

/** The groups `g[data-mistake]` of a sample, with their names in the DOM order. */
function mistakes(svg: SVGSVGElement): Element[] {
  return [...svg.querySelectorAll('g[data-mistake]')];
}

describe('the sample illustrations', () => {
  it('TC-R1-60-57 each sample is 1 inline svg with no raster and no link', () => {
    for (const { name, Component } of SAMPLES) {
      for (const lang of LANGS) {
        const html = renderToStaticMarkup(<Component lang={lang} />);
        const label = `${name} ${lang}`;
        expect(html.startsWith('<svg'), label).toBe(true);
        expect(html.match(/<svg[\s>]/g), label).toHaveLength(1);
        for (const part of [
          '<image',
          ' href=',
          'xlink:href',
          'data:',
          '<foreignObject',
          '<script',
          ' style="',
        ]) {
          expect(html, `${label}: ${part}`).not.toContain(part);
        }
        expect(html.length, label).toBeLessThan(20480);
        expect(
          one(renderDom(<Component lang={lang} />).root, 'svg', SVGSVGElement).classList.contains(
            'rb-sample',
          ),
          label,
        ).toBe(true);
      }
    }
  });

  it('TC-R1-60-58 the content of each sample', () => {
    for (const lang of LANGS) {
      // (1) The correct photo: the 138 x 177 frame and no cross.
      const photo = svgOf(<SamplePhotoCorrect lang={lang} />).svg;
      expect(photo.getAttribute('viewBox')).toBe('0 0 138 177');
      expect(photo.querySelectorAll('.rb-sample-cross')).toHaveLength(0);
      expect(photo.querySelectorAll('.rb-sample-frame')).toHaveLength(1);

      // (2) The 4 wrong photos: a frame, a cross and a label in each.
      const wrong = svgOf(<SamplePhotoMistakes lang={lang} />).svg;
      const photoGroups = mistakes(wrong);
      expect(photoGroups.map((group) => group.getAttribute('data-mistake'))).toEqual([
        'cap',
        'darkGlasses',
        'sideFace',
        'darkBackground',
      ]);
      for (const group of photoGroups) {
        const mistake = group.getAttribute('data-mistake') ?? '';
        expect(group.querySelectorAll('.rb-sample-frame'), mistake).toHaveLength(1);
        expect(group.querySelectorAll('.rb-sample-cross'), mistake).toHaveLength(1);
        const labels = group.querySelectorAll('text');
        expect(labels, mistake).toHaveLength(1);
        expect(text(labels[0] ?? null)).toBe(t(lang, `sample.label.${mistake}` as MessageKey));
      }
      if (lang === 'en') {
        expect(photoGroups.map((group) => text(group.querySelector('text')))).toEqual([
          'Cap',
          'Dark glasses',
          'Side face',
          'Dark background',
        ]);
      }

      // (3) The correct signature: the 350 x 90 frame and a longhand path, no font.
      const sign = svgOf(<SampleSignatureCorrect lang={lang} />).svg;
      expect(sign.getAttribute('viewBox')).toBe('0 0 350 90');
      expect(sign.querySelectorAll('path')).toHaveLength(1);
      expect(sign.querySelectorAll('text[font-family]')).toHaveLength(0);
      expect(sign.querySelectorAll('.rb-sample-cross')).toHaveLength(0);
      const stroke = one(sign as unknown as ParentNode, 'path', SVGPathElement);
      expect(stroke.getAttribute('fill')).toBe('none');
      expect(stroke.getAttribute('d')?.length ?? 0).toBeGreaterThan(100);

      // (4) The 2 wrong signatures: a cross in each.
      const signWrong = svgOf(<SampleSignatureWrong lang={lang} />).svg;
      const signGroups = mistakes(signWrong);
      expect(signGroups.map((group) => group.getAttribute('data-mistake'))).toEqual([
        'initials',
        'tailsCut',
      ]);
      for (const group of signGroups) {
        expect(group.querySelectorAll('.rb-sample-frame')).toHaveLength(1);
        expect(group.querySelectorAll('.rb-sample-cross')).toHaveLength(1);
      }

      // The colour of a frame, a cross and its disc comes from the class (theme tokens).
      for (const svg of [photo, wrong, sign, signWrong]) {
        const themed = all<Element>(
          svg as unknown as ParentNode,
          '.rb-sample-frame, .rb-sample-cross, .rb-sample-markground',
        );
        for (const element of themed) {
          expect(element.hasAttribute('stroke'), element.outerHTML).toBe(false);
          expect(element.hasAttribute('fill'), element.outerHTML).toBe(false);
        }
        // Each cross is a g.rb-sample-mark with 1 disc and 1 cross.
        for (const mark of all<Element>(svg as unknown as ParentNode, '.rb-sample-mark')) {
          expect(mark.tagName).toBe('g');
          expect(mark.querySelectorAll('circle.rb-sample-markground')).toHaveLength(1);
          expect(mark.querySelectorAll('path.rb-sample-cross')).toHaveLength(1);
        }
        expect(svg.querySelectorAll('.rb-sample-mark')).toHaveLength(
          svg.querySelectorAll('.rb-sample-cross').length,
        );
      }
    }
  });

  it('TC-R1-60-59 each sample has role img and a text alternative', () => {
    for (const { name, Component } of SAMPLES) {
      for (const lang of LANGS) {
        const { svg } = svgOf(<Component lang={lang} />);
        const label = `${name} ${lang}`;
        expect(svg.getAttribute('role'), label).toBe('img');
        const id = svg.getAttribute('aria-labelledby') ?? '';
        expect(id, label).not.toBe('');
        const title = svg.querySelector(':scope > title');
        expect(title?.getAttribute('id'), label).toBe(id);
        expect(text(title), label).toBe(t(lang, `sample.${name}.alt` as MessageKey));
      }
    }
    // 2 samples in 1 document have different ids.
    const { container } = render(
      <>
        <SamplePhotoCorrect lang="en" />
        <SamplePhotoCorrect lang="en" />
        <SampleSignatureWrong lang="bn" />
      </>,
    );
    const ids = [...container.querySelectorAll('svg')].map((svg) =>
      svg.getAttribute('aria-labelledby'),
    );
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) {
      expect(container.querySelectorAll(`[id="${id ?? ''}"]`)).toHaveLength(1);
    }
  });

  it('TC-R1-60-68 (samples) each sample renders with no console call', () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    try {
      for (const { Component } of SAMPLES) {
        for (const lang of LANGS) {
          renderToStaticMarkup(<Component lang={lang} />);
          render(<Component lang={lang} />);
        }
      }
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
