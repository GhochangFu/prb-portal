import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { assetPath, FONT_FILES, LICENSE_FILES, sha256 } from '@prb/ui/testing';
import { BASE_URL, V1280, V390 } from './helpers';

test('TC-R1-38-09 (portal) serves the 8 font files and the 3 licenses of the package, and nothing else', async ({
  request,
}) => {
  expect(FONT_FILES).toHaveLength(8);
  expect(LICENSE_FILES).toHaveLength(3);

  for (const name of FONT_FILES) {
    const res = await request.get(`/fonts/${name}`);
    expect(res.status(), name).toBe(200);
    expect(res.headers()['content-type'], name).toBe('font/woff2');
    const hash = createHash('sha256')
      .update(await res.body())
      .digest('hex');
    expect(hash, name).toBe(sha256(assetPath('fonts', name)));
  }

  for (const name of LICENSE_FILES) {
    const res = await request.get(`/fonts/${name}`);
    expect(res.status(), name).toBe(200);
    expect(res.headers()['content-type'], name).toMatch(/^text\/plain/);
    expect(await res.text(), name).toContain('SIL OPEN FONT LICENSE Version 1.1');
  }

  for (const path of [
    '/fonts/%2e%2e/package.json',
    '/fonts/noto-sans-devanagari-devanagari-400-normal.woff2',
    '/fonts/',
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(404);
    const body = await res.text();
    // No file list and no file content (the page names the path that it cannot find).
    expect(body, path).not.toContain('"dependencies"');
    expect(body, path).not.toContain('SIL OPEN FONT LICENSE');
    for (const name of [...FONT_FILES, ...LICENSE_FILES]) expect(body, path).not.toContain(name);
  }
});

for (const viewport of [V1280, V390]) {
  for (const path of ['/', '/bn']) {
    test(`TC-R1-38-84 (portal) ${path} loads each file from the portal, with no third-party host, at ${String(viewport.width)} px`, async ({
      browser,
    }) => {
      // A new context has an empty cache, so each font request gets the file (200, not 304).
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const urls: string[] = [];
      const fonts: { url: string; status: number }[] = [];
      page.on('request', (req) => urls.push(req.url()));
      page.on('response', (res) => {
        if (res.request().resourceType() === 'font') {
          fonts.push({ url: res.url(), status: res.status() });
        }
      });

      await page.goto(`${BASE_URL}${path}`);
      await page.waitForLoadState('networkidle');
      // The browser can ask for a font after the network is idle (after the layout): wait until the
      // fonts of the page are loaded and their answers are counted.
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await expect.poll(() => fonts.length).toBeGreaterThan(0);

      expect(urls.length).toBeGreaterThan(0);
      for (const url of urls) {
        expect(new URL(url).origin, url).toBe(BASE_URL);
        expect(url).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
      }
      expect(fonts.length).toBeGreaterThan(0);
      for (const font of fonts) expect(font.status, font.url).toBe(200);
      await context.close();
    });
  }
}
