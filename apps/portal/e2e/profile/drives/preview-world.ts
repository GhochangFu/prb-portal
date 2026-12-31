// The test drive with 10 documents that each candidate needs, and the files of the preview tests
// (R1-153 part 2). The drive is a copy of the certificate drive with 9 more documents.
import { J } from '@prb/files/test-support';
import type { CDPSession, Page, Request } from '@playwright/test';
import type { Apply } from './apply-world';
import { certDraft } from './cert-world';
import type { Drives } from './drives-world';
import { FILES_ORIGIN, P1, expect, type Upload } from './upload-world';

export const MANY = 't_many_2022';
export const SLOTS = [
  'document.madhyamik',
  ...Array.from({ length: 9 }, (_, n) => `document.paper_${String(n + 1)}`),
];

const withPapers = (text: string): string => {
  const config = JSON.parse(text) as { rules: { documents: unknown[] } };
  for (let n = 1; n <= 9; n += 1) {
    config.rules.documents.push({
      id: `paper_${String(n)}`,
      label: { en: `Test paper ${String(n)}`, bn: 'পরীক্ষার কাগজ' },
      contentTypes: ['application/pdf', 'image/jpeg'],
      maxKb: 500,
    });
  }
  return JSON.stringify(config);
};

const latin = (text: string): Buffer => Buffer.from(text, 'latin1');

/** A PDF of the pages, with a comment of `pad` bytes. `catalog`: more entries of the catalog. */
export function pdfOf(
  pages: readonly { content: string; image?: Buffer }[],
  { catalog = '', pad = 110_000 }: { catalog?: string; pad?: number } = {},
): Uint8Array {
  const objects: Buffer[] = [];
  const add = (body: Buffer | string): number =>
    objects.push(typeof body === 'string' ? latin(body) : body);
  add(''); // 1: the catalog
  add(''); // 2: the pages
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids = pages.map(({ content, image }) => {
    const stream = add(`<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`);
    const picture =
      image === undefined
        ? ''
        : `/XObject << /Im ${String(
            add(
              Buffer.concat([
                latin(
                  `<< /Type /XObject /Subtype /Image /Width 16 /Height 16 /Filter /JPXDecode /Length ${String(image.length)} >>\nstream\n`,
                ),
                image,
                latin('\nendstream'),
              ]),
            ),
          )} 0 R >>`;
    return add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 280] /Contents ${String(stream)} 0 R /Resources << /Font << /F1 ${String(font)} 0 R >> ${picture} >> >>`,
    );
  });
  objects[0] = latin(`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`);
  objects[1] = latin(
    `<< /Type /Pages /Kids [${kids.map((id) => `${String(id)} 0 R`).join(' ')}] /Count ${String(kids.length)} >>`,
  );
  const parts: Buffer[] = [latin(`%PDF-1.7\n%${'x'.repeat(pad)}\n`)];
  const offsets: number[] = [];
  let at = parts[0]?.length ?? 0;
  const push = (part: Buffer): void => {
    parts.push(part);
    at += part.length;
  };
  objects.forEach((body, n) => {
    offsets.push(at);
    push(Buffer.concat([latin(`${String(n + 1)} 0 obj\n`), body, latin('\nendobj\n')]));
  });
  const xref = at;
  push(
    latin(
      `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${offsets
        .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
        .join(
          '',
        )}trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF`,
    ),
  );
  return new Uint8Array(Buffer.concat(parts));
}

const line = (text: string): string => `BT /F1 14 Tf 20 200 Td (${text}) Tj ET`;

export const PDF_3 = pdfOf([1, 2, 3].map((n) => ({ content: line(`Test page ${String(n)}`) })));
/** A PDF that asks the reader to run a script when it opens. */
export const PDF_SCRIPT = pdfOf([{ content: line('Script') }], {
  catalog:
    '/OpenAction << /S /JavaScript /JS (globalThis.prbScriptRan = true; app.alert\\(1\\);) >>',
});
/** A PDF whose page is a red JPEG 2000 picture of 16 x 16 px. */
export const PDF_JPEG_2000 = pdfOf([
  {
    content: 'q 200 0 0 280 0 0 cm /Im Do Q',
    image: Buffer.from(
      'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABAAAwcHAAAAAAAPY29scgEAAAAAABAAAACtanAyY/9P/1EALwAAAAAAEAAAABAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAQEBAAB/1wAEEBASEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAKQAB/5PPtAgET8+0CAgfz7QICB+AgICAgICAgICAgID/2Q==',
      'base64',
    ),
  },
]);
/** A file that the API accepts as a PDF and no reader can open. */
export const PDF_BROKEN = new Uint8Array(latin(`%PDF-1.7\n${'x'.repeat(120_000)}\n%%EOF`));
/** A JPEG of 120 KiB whose header says 10,000 x 10,000 px. */
export const JPEG_100_MP = ((): Uint8Array => {
  const bytes = J(600, 400, 122_880).slice();
  const at = bytes.findIndex(
    (byte, n) => byte === 0xff && [0xc0, 0xc2].includes(bytes[n + 1] ?? 0),
  );
  bytes.set([0x27, 0x10, 0x27, 0x10], at + 5);
  return bytes;
})();

/** A draft of MANY with the files of the slots (a slot with no file stays empty). */
export async function manyDraft(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  files: readonly Uint8Array[],
): Promise<void> {
  await certDraft(page, drives, apply, upload, P1, MANY, withPapers);
  for (const [n, bytes] of files.entries()) {
    const slot = SLOTS[n] ?? '';
    const answer = await upload.apiUpload(page, slot, bytes, MANY);
    expect(answer.status(), `${slot} ${await answer.text()}`).toBe(200);
  }
}

export interface Traffic {
  links: string[];
  loads: string[];
  pdfjs: string[];
  /** All other requests to the API. */
  api: string[];
}

/** The requests of the page from now on. */
export function trafficOf(page: Page): Traffic {
  const traffic: Traffic = { links: [], loads: [], pdfjs: [], api: [] };
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (url.protocol === 'blob:') return;
    if (url.origin === FILES_ORIGIN) traffic.loads.push(url.pathname);
    else if (url.pathname.endsWith('/link')) traffic.links.push(url.pathname);
    else if (url.pathname.startsWith('/pdfjs/')) traffic.pdfjs.push(url.pathname);
    else if (url.pathname.startsWith('/candidate/v1/')) traffic.api.push(url.pathname);
  });
  return traffic;
}

export async function slowPhone(page: Page, rate: number): Promise<CDPSession> {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate });
  return session;
}
