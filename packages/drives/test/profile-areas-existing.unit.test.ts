import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reportText, runDrive } from '../src/index.js';
import { driveBytes, drivePath, driveText, rootBytes, DRIVES_ROOT } from './support/files.js';
import { masterCodes } from './support/efr.js';

/** Each committed configuration file `drives/<code>/v<n>.json`, read from the folder list. */
function committedFiles(): { code: string; name: string }[] {
  const files: { code: string; name: string }[] = [];
  for (const entry of readdirSync(DRIVES_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    for (const name of readdirSync(new URL(`${entry.name}/`, DRIVES_ROOT))) {
      if (/^v[0-9]+\.json$/.test(name)) {
        files.push({ code: entry.name, name });
      }
    }
  }
  return files.sort((a, b) => (`${a.code}/${a.name}` < `${b.code}/${b.name}` ? -1 : 1));
}

describe('TC-R1-87-43 the committed drives with the master codes', () => {
  const files = committedFiles();

  it('TC-R1-87-43 the folder has the 7 committed drive files', () => {
    expect(files).toHaveLength(7);
  });

  it.each(files)(
    'TC-R1-87-43 each committed drive gives its report file with the master codes ($code/$name)',
    ({ code, name }) => {
      const version = name.replace('.json', '');
      const report = runDrive({
        configPath: drivePath(code, name),
        config: driveBytes(code, name),
        candidates: driveBytes(code, `${version}.candidates.json`),
        openPoints: rootBytes('open-points.json'),
        areaCodes: masterCodes(),
      });
      expect(reportText(report)).toBe(driveText(code, `${version}.report.json`));
    },
  );
});
