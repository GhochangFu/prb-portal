// R1-61 (TC-R1-61-05, design §8.2 "Rules are data, not code"): the lists of the marital status,
// the religion and the community are constants of @prb/profile/rules. The portal forms take them
// from there and load no list; no SQL text of the profile reads a religion, community or MSP table;
// no route of the profile takes a list, table or procedure name from the request.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const PORTAL_PROFILE = 'apps/portal/components/profile';
const SERVER_DIRS = ['packages/profile/src', 'apps/api/src/profile'];

// The .ts and .tsx files of a folder of the repository, relative to the repository root.
function sourcesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// The names of an import of the module in the text.
function importedFrom(source: string, module: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
    if (match[2] !== module) continue;
    names.push(...(match[1] ?? '').split(',').map((name) => name.trim().replace(/^type\s+/, '')));
  }
  return names;
}

describe('the legacy lists of the profile', () => {
  it('TC-R1-61-05 the lists are constants', () => {
    const portal = sourcesOf(PORTAL_PROFILE);
    expect(portal.length).toBeGreaterThan(0);
    for (const file of portal) {
      const source = text(file);
      // A value of the lists written in the portal is a copy of the list.
      for (const value of ['hinduism', 'rajbansi']) {
        expect(new RegExp(`['"\`]${value}['"\`]`).test(source), `${file}: ${value}`).toBe(false);
      }
      // The portal loads no list of these values.
      for (const { line, text: code } of codeLinesOf(source)) {
        if (!code.includes('fetch(') && !code.includes('loadMasters(')) continue;
        expect(/religion|communit|marital/i.test(code), `${file}:${line}`).toBe(false);
      }
    }
    expect(importedFrom(text(`${PORTAL_PROFILE}/PersonalForm.tsx`), '@prb/profile/rules')).toEqual(
      expect.arrayContaining(['RELIGIONS', 'COMMUNITIES', 'MARITAL_STATUSES']),
    );
    // The API client of the browser has no path of such a list.
    const client = text('apps/portal/lib/candidate-api.client.ts');
    expect(/religion|communit|marital/i.test(client)).toBe(false);

    for (const dir of SERVER_DIRS) {
      const files = sourcesOf(dir);
      expect(files.length, dir).toBeGreaterThan(0);
      for (const file of files) {
        const source = text(file);
        for (const { line, text: code } of codeLinesOf(source)) {
          // An import of a module is not an SQL text.
          if (/^(import|export)\b/.test(code)) continue;
          expect(
            /from\s+["'`]?\w*(religion|community|msp)\w*/i.test(code),
            `${file}:${line}: ${code}`,
          ).toBe(false);
        }
      }
    }

    const routes = sourcesOf('apps/api/src/profile').filter((file) =>
      file.endsWith('.controller.ts'),
    );
    expect(routes.length).toBeGreaterThan(0);
    for (const file of routes) {
      const source = text(file);
      expect(/@(Param|Query)\(\s*['"`](list|table|procedure)/i.test(source), file).toBe(false);
      expect(/\.(params|query)\s*\.\s*(list|table|procedure)\b/i.test(source), file).toBe(false);
      expect(/\b(params|query)\s*\[\s*['"`](list|table|procedure)/i.test(source), file).toBe(false);
    }
  });
});
