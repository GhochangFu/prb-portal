// R1-88 (plan Task 1, a pin): each committed drive file has no key `pdf`. Its content hash, its
// facts and its committed report do not change with the key `pdf` of the loader. The hashes were
// recorded from the code of main before the first code change of R1-88.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reportText } from '../src/index.js';
import { loadDriveConfig } from '../src/loader.js';
import { committedReportText, reportOf, type DriveVersion } from './acceptance/committed.js';
import { DRIVES_ROOT, driveBytes, drivePath, driveText } from './support/files.js';

/** The content hash of each committed drive file on main (before R1-88). */
const HASHES: Readonly<Record<string, string>> = {
  'kp_cons_2024/v1.json': 'f4b9846f2f3f8c63aa8319d3475088fcce12a361c22002cb4cc330f53a41385d',
  'kp_cons_2024/v2.json': '929d195a090f6f34455c20ef16e2de0993eb4d2f364fad017fd99e4c0d2e1bc8',
  'kp_si_2023/v1.json': '41ba8d1a10ff3eb01eca6742b4f4aff7f812738301ee7acdc91136d7759208a2',
  'wbp_cons_2024/v1.json': '4378fcb9bb43e52a2fade97fc0b680aadb20920c32aff46f762bc423fb92e889',
  'wbp_cons_2024/v2.json': '0480df27240b5b697d1e061789e57ce0c6b8e2d952c48024971574cd2f6b5b28',
  'wbp_si_2024/v1.json': '0c207641755a6b6962d994676cab3a5e098de2e377252387c0433821eaca651f',
  'wbp_si_2024/v2.json': '1c139454c33e4eff721c24273f4ab71b1e7052d9508645047d0e8b53b58f74a6',
};

/** The files `drives/<code>/v<n>.json` of the repository, as [code, file name]. */
function driveFiles(): [string, string][] {
  const files: [string, string][] = [];
  for (const entry of readdirSync(DRIVES_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const name of readdirSync(new URL(`${entry.name}/`, DRIVES_ROOT))) {
      if (/^v[0-9]+\.json$/.test(name)) files.push([entry.name, name]);
    }
  }
  return files.sort((a, b) => `${a[0]}/${a[1]}`.localeCompare(`${b[0]}/${b[1]}`));
}

describe('R1-88 the committed drive files have no key pdf', () => {
  it('TC-R1-88-02 each committed drive file keeps its content hash, has no pdf facts and gives its committed report', () => {
    const files = driveFiles();
    expect(files.map(([code, name]) => `${code}/${name}`)).toEqual(Object.keys(HASHES).sort());
    for (const [code, name] of files) {
      const id = `${code}/${name}`;
      const result = loadDriveConfig(driveBytes(code, name), drivePath(code, name));
      if (!result.ok) throw new Error(`${id}: ${JSON.stringify(result.errors)}`);
      expect(result.contentHash, id).toBe(HASHES[id]);
      const reportName = name.replace('.json', '.report.json');
      const committed = JSON.parse(driveText(code, reportName)) as { contentHash: string };
      expect(result.contentHash, id).toBe(committed.contentHash);
      expect('pdf' in result.facts, id).toBe(false);
      expect(result.canonicalText, id).not.toContain('"pdf"');

      const version = Number(/^v([0-9]+)\.json$/.exec(name)?.[1]) as DriveVersion;
      const report = reportOf(
        code,
        driveBytes(code, `v${String(version)}.candidates.json`),
        version,
      );
      expect(reportText(report), id).toBe(committedReportText(code, version));
    }
  });
});
