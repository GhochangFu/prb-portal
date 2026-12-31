// The font files and the logo of the package (owner decision 4: self-hosted, with licenses).
// scripts/copy-assets.mjs copies the same names into the public folder of an app.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The 8 WOFF2 files (from @fontsource 5.3.0, the files of docs/ux/mockups/assets/fonts). */
export const FONT_FILES: readonly string[] = [
  'public-sans-latin-400-normal.woff2',
  'public-sans-latin-600-normal.woff2',
  'public-sans-latin-700-normal.woff2',
  'public-sans-latin-800-normal.woff2',
  'noto-sans-bengali-bengali-400-normal.woff2',
  'noto-sans-bengali-bengali-700-normal.woff2',
  'jetbrains-mono-latin-500-normal.woff2',
  'jetbrains-mono-latin-600-normal.woff2',
];

/** The 3 license files (SIL Open Font License 1.1). */
export const LICENSE_FILES: readonly string[] = [
  'LICENSE-public-sans.txt',
  'LICENSE-noto-sans-bengali.txt',
  'LICENSE-jetbrains-mono.txt',
];

/** The 4 WOFF2 files of console.css (R1-161, from @fontsource 6.0.2): only the console has them. */
export const CONSOLE_FONT_FILES: readonly string[] = [
  'ibm-plex-sans-latin-400-normal.woff2',
  'ibm-plex-sans-latin-600-normal.woff2',
  'ibm-plex-sans-latin-700-normal.woff2',
  'ibm-plex-mono-latin-400-normal.woff2',
];

/** The 2 license files of CONSOLE_FONT_FILES (SIL Open Font License 1.1). */
export const CONSOLE_LICENSE_FILES: readonly string[] = [
  'LICENSE-ibm-plex-sans.txt',
  'LICENSE-ibm-plex-mono.txt',
];

/** The folder of packages/ui: the first folder above this file with a package.json. */
function packageRoot(): string {
  let folder = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(folder, 'package.json'))) {
    const parent = dirname(folder);
    if (parent === folder) throw new Error('packages/ui has no package.json');
    folder = parent;
  }
  return folder;
}

/** The absolute path of a file in packages/ui/assets/<kind>. */
export function assetPath(kind: 'fonts' | 'logo', name: string): string {
  return join(packageRoot(), 'assets', kind, name);
}

/** The SHA-256 of a file, in hex. */
export function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}
