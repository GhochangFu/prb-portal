import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  assetPath,
  CONSOLE_FONT_FILES,
  CONSOLE_LICENSE_FILES,
  FONT_FILES,
  LICENSE_FILES,
  sha256,
} from '@prb/ui/testing';
import { V1280, V390 } from './helpers';

// R1-161: the console also serves its own font, IBM Plex.
const FONTS = [...FONT_FILES, ...CONSOLE_FONT_FILES];
const LICENSES = [...LICENSE_FILES, ...CONSOLE_LICENSE_FILES];

test('TC-R1-38-09 (console) serves the 12 font files and 5 licenses of the package, and nothing else', async ({
  request,
}) => {
  // The request context of Playwright has no cookie: no file needs a login.
  for (const name of FONTS) {
    const res = await request.get(`/fonts/${name}`);
    expect(res.status(), name).toBe(200);
    expect(res.headers()['content-type'], name).toBe('font/woff2');
    const hash = createHash('sha256')
      .update(await res.body())
      .digest('hex');
    expect(hash, name).toBe(sha256(assetPath('fonts', name)));
  }
  for (const name of LICENSES) {
    const res = await request.get(`/fonts/${name}`);
    expect(res.status(), name).toBe(200);
    expect(res.headers()['content-type'] ?? '', name).toMatch(/^text\/plain/);
    expect(await res.text(), name).toContain('SIL OPEN FONT LICENSE Version 1.1');
  }
  for (const path of [
    '/fonts/%2e%2e/package.json',
    '/fonts/noto-sans-devanagari-devanagari-400-normal.woff2',
    '/fonts/',
  ]) {
    // The URL parser makes /fonts/%2e%2e/package.json the path /package.json: a session page,
    // so the console sends the browser to the sign-in page (R1-24).
    const up = path.includes('%2e%2e');
    const res = await request.get(path, up ? { maxRedirects: 0 } : {});
    if (up) {
      expect(res.status(), path).toBe(303);
      expect(res.headers()['location'], path).toBe('/sign-in?returnTo=%2Fpackage.json');
    } else {
      expect(res.status(), path).toBe(404);
    }
    // The 404 page names the requested path, but no file of the folder and no file content.
    const body = await res.text();
    for (const name of [...FONTS, ...LICENSES]) expect(body, path).not.toContain(name);
    expect(body, path).not.toContain('SIL OPEN FONT LICENSE');
    expect(body, path).not.toMatch(/"dependencies"|"devDependencies"|"scripts"/);
  }
});

for (const viewport of [V1280, V390]) {
  test(`TC-R1-38-84 (console) loads every file from its own origin at ${String(viewport.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const requests: string[] = [];
    const fonts: { url: string; status: number }[] = [];
    page.on('request', (request) => requests.push(request.url()));
    page.on('response', (response) => {
      if (response.request().resourceType() === 'font') {
        fonts.push({ url: response.url(), status: response.status() });
      }
    });
    await page.goto('/sign-in');
    await page.waitForLoadState('networkidle');
    const origin = new URL(page.url()).origin;
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.filter((url) => new URL(url).origin !== origin)).toEqual([]);
    expect(requests.filter((url) => /fonts\.(googleapis|gstatic)\.com/.test(url))).toEqual([]);
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) expect(font.status, font.url).toBe(200);
  });
}
