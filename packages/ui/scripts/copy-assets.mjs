// Copies the assets of @prb/ui into the public folder of an app, before `next build` and
// `next dev`: node ../../packages/ui/scripts/copy-assets.mjs public [--console]
// Git ignores the copies (apps/*/public/fonts/, apps/*/public/logo/).
//
// The script copies only the names of the fixed lists below (the same names as FONT_FILES,
// LICENSE_FILES of src/testing/files.ts; TC-R1-38-07 compares the result). `--console` adds the
// fonts of console.css (R1-161): the portal does not serve them. It deletes the other
// files of the 2 target folders first, so that an old font file is not served.
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTS = [
  'public-sans-latin-400-normal.woff2',
  'public-sans-latin-600-normal.woff2',
  'public-sans-latin-700-normal.woff2',
  'public-sans-latin-800-normal.woff2',
  'noto-sans-bengali-bengali-400-normal.woff2',
  'noto-sans-bengali-bengali-700-normal.woff2',
  'jetbrains-mono-latin-500-normal.woff2',
  'jetbrains-mono-latin-600-normal.woff2',
  'LICENSE-public-sans.txt',
  'LICENSE-noto-sans-bengali.txt',
  'LICENSE-jetbrains-mono.txt',
];
const CONSOLE_FONTS = [
  'ibm-plex-sans-latin-400-normal.woff2',
  'ibm-plex-sans-latin-600-normal.woff2',
  'ibm-plex-sans-latin-700-normal.woff2',
  'ibm-plex-mono-latin-400-normal.woff2',
  'LICENSE-ibm-plex-sans.txt',
  'LICENSE-ibm-plex-mono.txt',
];
const LOGOS = ['wbprb-logo.png'];

const target = process.argv[2];
if (target === undefined || target === '') {
  console.error('Usage: node copy-assets.mjs <public folder of the app> [--console]');
  process.exit(1);
}

const assetsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const publicDir = resolve(process.cwd(), target);

for (const [folder, names] of [
  ['fonts', process.argv[3] === '--console' ? [...FONTS, ...CONSOLE_FONTS] : FONTS],
  ['logo', LOGOS],
]) {
  const to = resolve(publicDir, folder);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const name of names) {
    copyFileSync(resolve(assetsDir, folder, name), resolve(to, name));
  }
}
