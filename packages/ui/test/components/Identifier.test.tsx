import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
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
});
