// The fonts of the PDF: the font files of the portal (packages/ui/assets/fonts), embedded as data:
// URLs, so the renderer fetches nothing (design §12.3; no third-party font host).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export const PDF_FONT_FILES: readonly { family: string; weight: 400 | 700; file: string }[] =
  Object.freeze([
    { family: 'Public Sans', weight: 400, file: 'public-sans-latin-400-normal.woff2' },
    { family: 'Public Sans', weight: 700, file: 'public-sans-latin-700-normal.woff2' },
    {
      family: 'Noto Sans Bengali',
      weight: 400,
      file: 'noto-sans-bengali-bengali-400-normal.woff2',
    },
    {
      family: 'Noto Sans Bengali',
      weight: 700,
      file: 'noto-sans-bengali-bengali-700-normal.woff2',
    },
  ]);

/** The folder of the font files of @prb/ui. */
function uiFontsDir(): string {
  const uiPackage = createRequire(import.meta.url).resolve('@prb/ui/package.json');
  return join(dirname(uiPackage), 'assets', 'fonts');
}

function rulesOf(fontsDir: string): string {
  return PDF_FONT_FILES.map((font) => {
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(fontsDir, font.file));
    } catch {
      throw new Error(`font_missing: ${font.file}`);
    }
    return `@font-face{font-family:'${font.family}';font-weight:${String(font.weight)};font-style:normal;src:url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2')}`;
  }).join('');
}

let cached: string | undefined;

/** The @font-face rules with data: URLs. Read 1 time. Throws Error('font_missing: <file name>'). */
export function fontFaceCss(options: { fontsDir?: string } = {}): string {
  if (options.fontsDir !== undefined) return rulesOf(options.fontsDir);
  cached ??= rulesOf(uiFontsDir());
  return cached;
}
