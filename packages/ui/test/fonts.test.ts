// TC-R1-38-07, TC-R1-38-08: the self-hosted fonts of the package, their licenses, the logo, the copy
// step and the @font-face rules.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assetPath,
  CONSOLE_FONT_FILES,
  CONSOLE_LICENSE_FILES,
  FONT_FILES,
  LICENSE_FILES,
  sha256,
} from '../src/testing/index.js';
import { packageDir, parseRules, readText, repoDir } from './support/css.js';

const mockupFonts = join(repoDir, 'docs/ux/mockups/assets/fonts');

const EXPECTED_FONTS = [
  'public-sans-latin-400-normal.woff2',
  'public-sans-latin-600-normal.woff2',
  'public-sans-latin-700-normal.woff2',
  'public-sans-latin-800-normal.woff2',
  'noto-sans-bengali-bengali-400-normal.woff2',
  'noto-sans-bengali-bengali-700-normal.woff2',
  'jetbrains-mono-latin-500-normal.woff2',
  'jetbrains-mono-latin-600-normal.woff2',
];
const EXPECTED_LICENSES = [
  'LICENSE-public-sans.txt',
  'LICENSE-noto-sans-bengali.txt',
  'LICENSE-jetbrains-mono.txt',
];

// R1-161: the fonts of console.css. Only an app that asks for them gets them.
const CONSOLE_FONTS = [
  'ibm-plex-sans-latin-400-normal.woff2',
  'ibm-plex-sans-latin-600-normal.woff2',
  'ibm-plex-sans-latin-700-normal.woff2',
  'ibm-plex-mono-latin-400-normal.woff2',
  'LICENSE-ibm-plex-sans.txt',
  'LICENSE-ibm-plex-mono.txt',
];

describe('font files', () => {
  let tempDir: string | undefined;
  afterEach(() => {
    if (tempDir !== undefined) rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  });

  it('TC-R1-38-07 has the 8 WOFF2 files and 3 licenses of the mockups, with the same hashes', () => {
    expect([...FONT_FILES].sort()).toEqual([...EXPECTED_FONTS].sort());
    expect([...LICENSE_FILES].sort()).toEqual([...EXPECTED_LICENSES].sort());

    const folder = join(packageDir, 'assets/fonts');
    expect(readdirSync(folder).sort()).toEqual(
      [...EXPECTED_FONTS, ...EXPECTED_LICENSES, ...CONSOLE_FONTS].sort(),
    );
    for (const name of [...EXPECTED_FONTS, ...EXPECTED_LICENSES]) {
      expect(assetPath('fonts', name)).toBe(join(folder, name));
      expect(sha256(assetPath('fonts', name)), name).toBe(sha256(join(mockupFonts, name)));
      expect(name.toLowerCase()).not.toContain('devanagari');
    }
    for (const name of EXPECTED_LICENSES) {
      expect(readText(assetPath('fonts', name)), name).toContain(
        'SIL OPEN FONT LICENSE Version 1.1',
      );
    }
  });

  it('TC-R1-38-07 has the logo of the design system', () => {
    const logo = assetPath('logo', 'wbprb-logo.png');
    expect(logo).toBe(join(packageDir, 'assets/logo/wbprb-logo.png'));
    expect(readdirSync(join(packageDir, 'assets/logo'))).toEqual(['wbprb-logo.png']);
    expect(sha256(logo)).toBe(
      sha256(join(repoDir, 'docs/design-system/assets/Logos/wbprb-logo.png')),
    );
  });

  it('TC-R1-38-07 copy-assets.mjs copies exactly the 11 font files and the logo', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'prb-ui-assets-'));
    const publicDir = join(tempDir, 'public');
    mkdirSync(join(publicDir, 'fonts'), { recursive: true });
    writeFileSync(join(publicDir, 'fonts', 'old.woff2'), 'old');

    execFileSync(process.execPath, [join(packageDir, 'scripts/copy-assets.mjs'), publicDir]);

    const fonts = readdirSync(join(publicDir, 'fonts')).sort();
    expect(fonts).toEqual([...EXPECTED_FONTS, ...EXPECTED_LICENSES].sort());
    for (const name of fonts) {
      expect(sha256(join(publicDir, 'fonts', name)), name).toBe(sha256(assetPath('fonts', name)));
    }
    expect(readdirSync(join(publicDir, 'logo'))).toEqual(['wbprb-logo.png']);
    expect(sha256(join(publicDir, 'logo', 'wbprb-logo.png'))).toBe(
      sha256(assetPath('logo', 'wbprb-logo.png')),
    );
  });
});

describe('the fonts of the console', () => {
  it('TC-R1-161-03 --console copies the 4 IBM Plex files and their 2 licences too', () => {
    expect([...CONSOLE_FONT_FILES, ...CONSOLE_LICENSE_FILES]).toEqual(CONSOLE_FONTS);
    for (const name of CONSOLE_LICENSE_FILES) {
      expect(readText(assetPath('fonts', name)), name).toContain(
        'SIL OPEN FONT LICENSE Version 1.1',
      );
    }
    const dir = mkdtempSync(join(tmpdir(), 'prb-ui-assets-'));
    try {
      const script = join(packageDir, 'scripts/copy-assets.mjs');
      execFileSync(process.execPath, [script, dir, '--console']);
      expect(readdirSync(join(dir, 'fonts')).sort()).toEqual(
        [...EXPECTED_FONTS, ...EXPECTED_LICENSES, ...CONSOLE_FONTS].sort(),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('TC-R1-161-03 console.css loads each of the 4 files from /fonts/', () => {
    const urls = parseRules(readText(join(packageDir, 'src/styles/console.css')))
      .filter((rule) => rule.selector === '@font-face')
      .map((rule) => rule.declarations.find((d) => d.property === 'src')?.value);
    expect(urls).toEqual(CONSOLE_FONT_FILES.map((name) => `url('/fonts/${name}') format('woff2')`));
  });
});

describe('fonts.css', () => {
  const faces = parseRules(readText(join(packageDir, 'src/styles/fonts.css'))).filter(
    (rule) => rule.selector === '@font-face',
  );
  const get = (index: number, property: string): string =>
    faces[index]?.declarations.find((d) => d.property === property)?.value ?? '';

  it('TC-R1-38-08 has 8 @font-face rules with local /fonts/ paths and the Bengali ranges', () => {
    const families = faces.map((_face, i) => `${get(i, 'font-family')} ${get(i, 'font-weight')}`);
    expect(families.map((text) => text.replace(/["']/g, ''))).toEqual([
      'Public Sans 400',
      'Public Sans 600',
      'Public Sans 700',
      'Public Sans 800',
      'Noto Sans Bengali 400',
      'Noto Sans Bengali 700',
      'JetBrains Mono 500',
      'JetBrains Mono 600',
    ]);

    faces.forEach((_face, i) => {
      expect(get(i, 'font-display')).toBe('swap');
      const src = get(i, 'src');
      const urls = [...src.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1] ?? '');
      expect(urls, src).toHaveLength(1);
      expect(src).toMatch(/format\(['"]woff2['"]\)/);
      const url = urls[0] ?? '';
      expect(url.startsWith('/fonts/'), url).toBe(true);
      expect(url.startsWith('//')).toBe(false);
      expect(url).not.toMatch(/^[a-z]+:/i);
      expect(EXPECTED_FONTS).toContain(url.slice('/fonts/'.length));
      expect(get(i, 'unicode-range')).not.toContain('U+0900');
    });

    for (const i of [4, 5]) {
      const range = get(i, 'unicode-range');
      expect(range).toContain('U+0980-09FE');
      expect(range).toContain('U+20B9');
    }
  });
});
