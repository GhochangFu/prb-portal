// R1-155: the turns of the 2 kinds of PDF on the 1 browser of the worker. The renderer is a fake.
import { PdfRenderError, type PdfRenderer } from '@prb/documents';
import { describe, expect, it } from 'vitest';
import { createRenderTurns } from '../src/render-turns.js';

/** A renderer whose renders end only when the test ends them. */
function heldRenderer() {
  const started: string[] = [];
  const ends = new Map<string, { ok: () => void; fail: () => void }>();
  let closed = 0;
  const renderer: PdfRenderer = {
    render: (html) =>
      new Promise((resolve, reject) => {
        started.push(html);
        ends.set(html, {
          ok: () => {
            resolve(new TextEncoder().encode(html));
          },
          fail: () => {
            reject(new PdfRenderError('render_failed'));
          },
        });
      }),
    close: () => {
      closed += 1;
      return Promise.resolve();
    },
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const end = async (html: string, how: 'ok' | 'fail' = 'ok') => {
    ends.get(html)?.[how]();
    await settle();
  };
  return { renderer, started, settle, end, closedCount: () => closed };
}

describe('the turns of the PDF renders', () => {
  it('TC-R1-155-05 a waiting draft goes before a final PDF that waits longer', async () => {
    const h = heldRenderer();
    const turns = createRenderTurns(h.renderer, { slots: 2, draftsInRow: 3 });
    const all = [turns.final.render('f1'), turns.final.render('f2'), turns.final.render('f3')];
    all.push(turns.draft.render('d1'));
    await h.settle();
    expect(h.started).toEqual(['f1', 'f2']);
    await h.end('f1');
    expect(h.started).toEqual(['f1', 'f2', 'd1']);
    await h.end('f2');
    expect(h.started).toEqual(['f1', 'f2', 'd1', 'f3']);
    await h.end('d1');
    await h.end('f3');
    const texts = (await Promise.all(all)).map((pdf) => new TextDecoder().decode(pdf));
    expect(texts).toEqual(['f1', 'f2', 'f3', 'd1']);
  });

  it('TC-R1-155-06 after 3 drafts in a row a waiting final PDF has its turn', async () => {
    const h = heldRenderer();
    const turns = createRenderTurns(h.renderer, { slots: 1, draftsInRow: 3 });
    const all = ['d0', 'd1', 'd2', 'd3', 'd4'].map((name) => turns.draft.render(name));
    all.push(turns.final.render('f1'));
    await h.settle();
    for (const name of ['d0', 'd1', 'd2', 'd3']) await h.end(name);
    expect(h.started).toEqual(['d0', 'd1', 'd2', 'd3', 'f1']);
    await h.end('f1');
    expect(h.started).toEqual(['d0', 'd1', 'd2', 'd3', 'f1', 'd4']);
    await h.end('d4');
    await Promise.all(all);
  });

  it('TC-R1-155-07 a render that fails gives its turn back and keeps its error', async () => {
    const h = heldRenderer();
    const turns = createRenderTurns(h.renderer, { slots: 1, draftsInRow: 3 });
    const bad = turns.final.render('f1');
    const good = turns.draft.render('d1');
    const seen = expect(bad).rejects.toMatchObject({ code: 'render_failed' });
    await h.settle();
    await h.end('f1', 'fail');
    await seen;
    expect(h.started).toEqual(['f1', 'd1']);
    await h.end('d1');
    expect(new TextDecoder().decode(await good)).toBe('d1');
    await turns.draft.close();
    expect(h.closedCount()).toBe(1);
  });
});
