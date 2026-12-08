import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { primitiveFixtures } from '../../src/fixtures/primitives.js';
import { Identifier } from '../../src/primitives/index.js';

describe('Identifier', () => {
  it('TC-R1-38-16 (rb-id) an identifier stays in Latin characters on a Bengali page', () => {
    const html = renderToStaticMarkup(
      <div lang="bn">
        <Identifier>WBPRB/CON/26/0041273</Identifier>
      </div>,
    );
    expect(html).toBe('<div lang="bn"><span class="rb-id">WBPRB/CON/26/0041273</span></div>');
    expect(html).not.toMatch(/[০-৯]/);
  });

  it('TC-R1-38-10 (fixture) the fonts sample has the 6 texts, with the identifier in Latin', () => {
    const html = renderToStaticMarkup(
      primitiveFixtures['fonts-sample']?.render({ lang: 'bn', params: {} }),
    );
    for (const text of ['অনন্যা মণ্ডল', 'ক্ষ', '₹১৭০', 'মোবাইল নম্বর', 'Ananya মণ্ডল']) {
      expect(html).toContain(text);
    }
    expect(html).toMatch(/<label class="rb-label"[^>]*>মোবাইল নম্বর<\/label>/);
    expect(html).toContain('<span class="rb-id">WBPRB25R0412887</span>');
  });
});
