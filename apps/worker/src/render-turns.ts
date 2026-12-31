// The turns of the PDF renders on the 1 browser of the worker (R1-155). The final PDFs and the draft
// PDFs have 2 queues but use the same processor time. At most `slots` renders run at a time. A
// waiting draft goes first, because its candidate waits for it on the page. After `draftsInRow`
// drafts in a row, a waiting final PDF has its turn: its job holds a database transaction, and the
// confirmation messages use the same queue.
import type { PdfRenderer } from '@prb/documents';

export interface RenderTurns {
  /** The renderer for the final PDFs. */
  final: PdfRenderer;
  /** The renderer for the draft PDFs: first in the line. */
  draft: PdfRenderer;
}

export function createRenderTurns(
  renderer: PdfRenderer,
  options: { slots: number; draftsInRow: number },
): RenderTurns {
  const drafts: (() => void)[] = [];
  const finals: (() => void)[] = [];
  let running = 0;
  let inRow = 0;

  const startNext = (): void => {
    while (running < options.slots) {
      const finalTurn = finals.length > 0 && (drafts.length === 0 || inRow >= options.draftsInRow);
      const start = finalTurn ? finals.shift() : drafts.shift();
      if (start === undefined) return;
      // Only a draft that passes a waiting final PDF counts.
      inRow = finalTurn || finals.length === 0 ? 0 : inRow + 1;
      running += 1;
      start();
    }
  };

  const inLine = (line: (() => void)[]): PdfRenderer => ({
    render: async (html) => {
      await new Promise<void>((resolve) => {
        line.push(resolve);
        startNext();
      });
      try {
        return await renderer.render(html);
      } finally {
        running -= 1;
        startNext();
      }
    },
    close: () => renderer.close(),
  });

  return { final: inLine(finals), draft: inLine(drafts) };
}
