// Copies pdf.js into the public folder of the portal, before `next build` and `next dev` (R1-153
// part 2): the page loads it from our own origin, and only when a PDF is on the screen. The folder
// has the version in its name (components/apply/files/pdfjs-version.ts has the same version), so a browser can keep the files for a long time. Git ignores the
// copy (apps/*/public/pdfjs/).
//
// The `legacy` build is for the older browsers of phones. The 2 `nowasm` files decode JPEG 2000 and
// JBIG2 pictures as JavaScript: the CSP permits no wasm.
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const portal = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const from = resolve(portal, 'node_modules/pdfjs-dist');
const { version } = JSON.parse(readFileSync(resolve(from, 'package.json'), 'utf8'));
const root = resolve(portal, 'public/pdfjs');
const to = resolve(root, version);

rmSync(root, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const [source, target] of [
  ['legacy/build/pdf.min.mjs', 'pdf.min.mjs'],
  ['legacy/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
  ['wasm/openjpeg_nowasm_fallback.js', 'wasm/openjpeg_nowasm_fallback.js'],
  ['wasm/jbig2_nowasm_fallback.js', 'wasm/jbig2_nowasm_fallback.js'],
  ['wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_OPENJPEG'],
  ['wasm/LICENSE_JBIG2', 'wasm/LICENSE_JBIG2'],
  ['wasm/LICENSE_PDFJS_OPENJPEG', 'wasm/LICENSE_PDFJS_OPENJPEG'],
  ['wasm/LICENSE_PDFJS_JBIG2', 'wasm/LICENSE_PDFJS_JBIG2'],
  ['cmaps', 'cmaps'],
  ['standard_fonts', 'standard_fonts'],
  ['LICENSE', 'LICENSE'],
]) {
  cpSync(resolve(from, source), resolve(to, target), { recursive: true });
}
