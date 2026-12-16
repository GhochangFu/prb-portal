import { createHash } from 'node:crypto';
import { isReadablePdf } from '@prb/files';
import { describe, expect, it } from 'vitest';
import { PdfRenderError } from '../src/renderer.js';
import { createFakeRenderer } from '../src/test-support/fake-renderer.js';

describe('createFakeRenderer', () => {
  it('TC-R1-17-21 the fake renderer gives a readable PDF and the planned errors', async () => {
    const renderer = createFakeRenderer();
    const html = '<!doctype html><p>x</p>';
    const pdf = await renderer.render(html);
    const text = Buffer.from(pdf).toString('latin1');
    const hex = createHash('sha256').update(html).digest('hex');
    expect(text).toBe(`%PDF-1.4\n% fake ${hex}\n%%EOF\n`);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(isReadablePdf(pdf)).toBe(true);
    expect(renderer.calls).toEqual([html]);

    const error = new PdfRenderError('render_timeout');
    renderer.failNext(2, error);
    await expect(renderer.render('a')).rejects.toBe(error);
    await expect(renderer.render('b')).rejects.toBe(error);
    await expect(renderer.render('c')).resolves.toBeInstanceOf(Uint8Array);
    expect(renderer.calls).toEqual([html, 'a', 'b', 'c']);
    await renderer.close();

    expect(error.code).toBe('render_timeout');
    expect(error.message).toBe('render_timeout');
    expect(String(new PdfRenderError('renderer_unavailable'))).toBe(
      'PdfRenderError: renderer_unavailable',
    );
  });
});
