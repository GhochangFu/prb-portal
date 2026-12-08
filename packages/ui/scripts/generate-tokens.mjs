// Writes src/styles/tokens.css from docs/design-system/tokens.json.
// Run after `pnpm --filter @prb/ui build`: node packages/ui/scripts/generate-tokens.mjs
// TC-R1-38-02 fails when tokens.json changes and tokens.css is not written again.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTokensCss } from '../dist/src/tokens/tokens-css.js';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tokensJson = resolve(packageDir, '..', '..', 'docs', 'design-system', 'tokens.json');
const tokensCss = resolve(packageDir, 'src', 'styles', 'tokens.css');

writeFileSync(tokensCss, generateTokensCss(JSON.parse(readFileSync(tokensJson, 'utf8'))));
console.log(`Wrote ${tokensCss}`);
