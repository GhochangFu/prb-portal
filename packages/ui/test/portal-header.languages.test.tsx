// @vitest-environment jsdom
// R1-151 point 3: a host can hide the language links of the header, as in the utility bar.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PortalHeader } from '../src/shell/index.js';

const display = { theme: 'light', textSize: 100 } as const;

function headerOf(languages?: boolean): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(
    <PortalHeader lang="en" path="/drives?page=2" display={display} languages={languages} />,
  );
  return host;
}

describe('the language links of the header', () => {
  it('TC-R1-151-22 (header) languages false: no language group; the default has the 2 links', () => {
    const off = headerOf(false);
    expect(off.querySelectorAll('.rb-bar-lang, [hreflang], a[href^="/bn"]')).toHaveLength(0);
    for (const host of [headerOf(), headerOf(true)]) {
      expect(
        [...host.querySelectorAll('[hreflang]')].map((link) => link.getAttribute('href')),
      ).toEqual(['/drives?page=2', '/bn/drives?page=2']);
      host.querySelector('.rb-bar-lang')?.remove();
      // The rest of the header is the same.
      const rest = (root: HTMLElement): string => root.innerHTML.replaceAll(/_r_\w+_|_R_\w*_/g, '');
      expect(rest(host)).toBe(rest(off));
    }
  });
});
