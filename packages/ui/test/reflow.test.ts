// @vitest-environment jsdom
// TC-R1-38-76 (helper): the reflow helper that the e2e tests run in the browser.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AXE_TAGS, findReflowProblems } from '../src/testing/index.js';

describe('findReflowProblems', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    Reflect.deleteProperty(document.documentElement, 'scrollWidth');
  });

  it('TC-R1-38-76 (helper) an empty page has no reflow problem', () => {
    expect(findReflowProblems(320)).toEqual([]);
  });

  it('TC-R1-38-76 (helper) a page with hidden and zero-size elements has no reflow problem', () => {
    document.body.innerHTML =
      '<main><p>Text</p><div hidden><span>Hidden</span></div>' +
      '<div role="region" tabindex="0"><table><tr><td>Wide</td></tr></table></div></main>';
    expect(findReflowProblems(320)).toEqual([]);
  });

  it('TC-R1-38-76 (helper) names a wide page, a wide element and cut text', () => {
    document.body.innerHTML =
      '<main><p id="wide">Wide</p><p id="cut">A long text that is cut</p>' +
      '<div role="region" tabindex="0"><p id="scrolled">Wide in a scroll region</p></div>' +
      '<span id="sr">Text for a screen reader</span></main>';
    const sizes: Record<string, { right: number; width: number; height: number }> = {
      wide: { right: 400, width: 400, height: 20 },
      cut: { right: 300, width: 280, height: 20 },
      scrolled: { right: 900, width: 900, height: 20 },
      sr: { right: 999, width: 1, height: 1 },
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const size = sizes[this.id] ?? { right: 100, width: 100, height: 20 };
      return DOMRect.fromRect({
        x: size.right - size.width,
        y: 0,
        width: size.width,
        height: size.height,
      });
    });
    Object.defineProperty(document.documentElement, 'scrollWidth', {
      configurable: true,
      value: 410,
    });
    const cut = document.getElementById('cut');
    if (cut === null) throw new Error('no #cut');
    cut.setAttribute('style', 'overflow: hidden');
    Object.defineProperty(cut, 'scrollWidth', { configurable: true, value: 500 });
    Object.defineProperty(cut, 'clientWidth', { configurable: true, value: 280 });

    expect(findReflowProblems(320)).toEqual([
      'document: scrollWidth 410 > 320',
      'p#wide: right 400 > 320',
      'p#cut: text cut (scrollWidth 500 > clientWidth 280)',
    ]);
  });

  it('TC-R1-38-76 (helper) the axe tags are those of the phase A check', () => {
    expect(AXE_TAGS).toEqual(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']);
  });
});
