// Copies the assets of @prb/ui into the public folder of an app, before `next build` and
// `next dev`: node ../../packages/ui/scripts/copy-assets.mjs public
// Git ignores the copies (apps/*/public/fonts/, apps/*/public/logo/).
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const target = process.argv[2];
if (target === undefined || target === '') {
  console.error('Usage: node copy-assets.mjs <public folder of the app>');
  process.exit(1);
}

const publicDir = resolve(process.cwd(), target);
for (const folder of ['fonts', 'logo']) {
  mkdirSync(resolve(publicDir, folder), { recursive: true });
}
