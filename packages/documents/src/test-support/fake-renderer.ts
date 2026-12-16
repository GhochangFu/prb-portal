// The fake PDF renderer of the tests with no browser (the groups `apps` of CI).
import { createHash } from 'node:crypto';
import type { PdfRenderer } from '../renderer.js';

export interface FakeRenderer extends PdfRenderer {
  /** Each HTML text that render got. */
  readonly calls: string[];
  /** The next `times` calls throw the error (a PdfRenderError or another error). */
  failNext(times: number, error: Error): void;
}

/** The PDF of the fake: `%PDF-1.4\n% fake <sha256 hex of the html>\n%%EOF\n` as bytes. */
export function createFakeRenderer(): FakeRenderer {
  const calls: string[] = [];
  let failures = 0;
  let failure: Error | undefined;
  return {
    calls,
    failNext(times: number, error: Error): void {
      failures = times;
      failure = error;
    },
    render(html: string): Promise<Uint8Array> {
      calls.push(html);
      if (failures > 0 && failure !== undefined) {
        failures -= 1;
        return Promise.reject(failure);
      }
      const hex = createHash('sha256').update(html, 'utf8').digest('hex');
      return Promise.resolve(new TextEncoder().encode(`%PDF-1.4\n% fake ${hex}\n%%EOF\n`));
    },
    close(): Promise<void> {
      return Promise.resolve();
    },
  };
}
