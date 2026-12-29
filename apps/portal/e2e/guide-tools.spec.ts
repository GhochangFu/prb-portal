// R1-144: the parts of the guide script that need a browser and no service: the marks of a picture,
// a drive file with no answer, and the guard of the first pictures.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createCamera, SETS, type SetName } from '../guide/camera';
import { parseDriveFile } from '../guide/drive-file';
import { fillArea } from '../guide/fill';
import { makeGuide } from '../guide/make-guide';

const CODE = '482915';
const RED =
  'display:block;width:180px;height:40px;border:0;padding:0;color:#f00;background:#f00;margin:0 0 700px 40px';

/** true for each point of the picture that is red. */
async function redAt(page: Page, bytes: Buffer, points: [number, number][]): Promise<boolean[]> {
  return page.evaluate(
    async ([data, places]) => {
      const image = new Image();
      image.src = `data:image/webp;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      context?.drawImage(image, 0, 0);
      return places.map(([x, y]) => {
        const [r = 0, g = 0] = context?.getImageData(x, y, 1, 1).data ?? [];
        return r > 180 && g < 90;
      });
    },
    [bytes.toString('base64'), points] as [string, [number, number][]],
  );
}

test('TC-R1-144-18 each mark is on its field in the picture, at both widths', async ({
  browser,
}) => {
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  const page = await context.newPage();
  const darkroom = await context.newPage();
  await page.bringToFront();
  await page.setContent(
    `<main id="main" style="background:#fff"><h1>Page</h1><p style="height:300px">Text</p>
     <button type="button" id="a" style="${RED}">A</button>
     <button type="button" id="b" style="${RED}">B</button>
     <button type="button" id="c" style="${RED}">C</button></main>`,
  );
  const camera = createCamera({ page, darkroom, secrets: () => [] });
  const parts = await camera.take('test', {
    root: '#main',
    marks: { a: page.locator('#a'), b: page.locator('#b'), c: page.locator('#c') },
  });
  // The fields are far from each other, so there is more than 1 picture.
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.flatMap(({ fields }) => fields.map(({ mark }) => mark.id))).toEqual(['a', 'b', 'c']);
  for (const { pictures, fields } of parts) {
    for (const set of Object.keys(SETS) as SetName[]) {
      const { scale } = SETS[set];
      for (const { mark, boxes } of fields) {
        const box = boxes[set];
        if (box === undefined) throw new Error(`${mark.id} has no box ${set}`);
        const { x, y, w, h } = box;
        // The mark has a space of 5 CSS pixels around the field.
        const inside = 8 * scale;
        const found = await redAt(darkroom, pictures[set].bytes, [
          [x + inside, y + inside],
          [x + w - inside, y + h - inside],
          [x + scale, y + scale],
          [x + w - scale, y + h - scale],
        ]);
        expect(found, `${mark.id} ${set}`).toEqual([true, true, false, false]);
      }
    }
  }
  await context.close();
});

test('TC-R1-144-15 a missing required answer stops the script with its label and options', async ({
  page,
}) => {
  await page.setContent(
    `<main id="main"><label for="n">Your name</label><input id="n" name="name" required />
     <label for="h">Hill area</label><select id="h" name="hill_area" required>
     <option value="">Select</option><option value="y">Yes</option><option value="n">No</option>
     </select><label for="o">Other</label><input id="o" name="other" /></main>`,
  );
  const missing = fillArea(page, '#main', { name: 'ASHA TESTCANDIDATE' });
  await expect(missing).rejects.toThrow(/hill_area.*Hill area.*Yes.*No/s);
  await expect(missing).rejects.not.toThrow(/Your name|Other/);
  expect(await fillArea(page, '#main', { hill_area: 'Yes', name: 'ASHA' })).toHaveLength(2);
  await expect(page.locator('#h')).toHaveValue('y');
});

test('TC-R1-144-14 a page that shows the known code gives no picture, from the first screen', async ({
  browser,
}, info) => {
  const file = new URL('../guide/drives/t_guide_2018.json', import.meta.url);
  const read = parseDriveFile(JSON.parse(await readFile(file, 'utf8')));
  if (!read.ok) throw new Error(read.message);
  const server = createServer((_request, response) => {
    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<!doctype html><main id="main"><h1>Sign up</h1><p>Code ${CODE}</p></main>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const out = join(info.outputDir, 'guides');
  try {
    await expect(
      makeGuide({
        browser,
        baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
        drive: read.file,
        out,
        knownCode: CODE,
        codeFor: () => Promise.resolve(CODE),
        log: () => undefined,
      }),
    ).rejects.toThrow('No picture of 01-sign-up: the page shows "secret".');
  } finally {
    server.close();
    await rm(out, { recursive: true, force: true });
  }
});
