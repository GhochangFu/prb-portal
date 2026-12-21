// R1-16 (lead decision L1): the new optional keys of the drive file do not change a file of
// `drives/`. The list of the files and the SHA-256 of each file are the values of `main` before
// R1-16.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const DRIVES = 'drives';

const HASHES: Record<string, string> = {
  'kp_cons_2024/v1.candidates.json':
    '91dd3df5af8803e4248c2a4b245aef88bb175685840dfd2b32235b96522c4897',
  'kp_cons_2024/v1.json': 'c8a63367e4d5345d26c03ad6d2b5a120a3689e2e0a7827de715bcf455f94c347',
  'kp_cons_2024/v1.report.json': 'de68b39956457519491f9b08a8eb013900e3a17729a0c6d965972b656f9cbe07',
  'kp_si_2023/v1.candidates.json':
    '0728a922131d6a7a18396fdd6e8063ab635e0e353b24723f31f739e0e3681309',
  'kp_si_2023/v1.json': '1cf6c21fa60d98e9d5b99b47db45b2c11fe32005974c8d8bfe6b4f04f65ddf25',
  'kp_si_2023/v1.report.json': '0311d73f962be4d82d776aa56a66b058760dd3979debfb5057e9e5cf1db11b07',
  'open-points.json': 'e0bff6f2d0123084e0631f82fe3f41311105610ea6257f16f92147259228b13c',
  'wbp_cons_2024/v1.candidates.json':
    '99f7a3fa10e52a1300e822102c60938778ecf1719be71e91a0a270662eac3d2f',
  'wbp_cons_2024/v1.json': 'f610f014b6bfc57818c42ee0328dc7dd1f62549237d1f2475d3e549aebd6f278',
  'wbp_cons_2024/v1.report.json':
    'b797734413c5ef031fd8cb915269b9904e35f4cd061a32de33ef614fc7746907',
  'wbp_si_2024/v1.candidates.json':
    '9b5fdfd476607a9b5420b042779171927e89e14624bbc65f9ef3b387cdad0fc7',
  'wbp_si_2024/v1.json': '5b431bd8892651c8de6bfeac93b3fa1690bed6e016d90bd1833a837b4459156a',
  'wbp_si_2024/v1.report.json': 'cbd28cfeedc3964894640e2520dbbcdd7a3cbd3dcfae811427090321f63d0026',
};

// R1-61 (TC-R1-61-65): the 9 `v2` files of the 3 drives of 2024 are the only new files. Their
// hashes are the values of R1-61 (the `msp`, `msp_from` and `msp_to` labels of 2026-12-17, with
// the `msp_from` and `msp_to` labels of the legacy item 14c, included); the 13 old values above do
// not change.
const V2_HASHES: Record<string, string> = {
  'kp_cons_2024/v2.candidates.json':
    '09e76f23b1b69d59d77fb62b3b36a1902054edb0db947157ef47696a336d4f43',
  'kp_cons_2024/v2.json': '571ea458fa7395272e40f82151434166b0efb071caf9856d31f223a73f04d972',
  'kp_cons_2024/v2.report.json': '278f5e8750d8a6fc7909b67c900411c36fae92aecb36a41f63d431861c2a77e5',
  'wbp_cons_2024/v2.candidates.json':
    '7de79af1142ed1795d0636df325af39f393b0b412e1001fd7920ca9459f18f92',
  'wbp_cons_2024/v2.json': '80ff93f64b4a5da1dcd2d35e35df2cc3f790086a6e1a02c102483bf1eb434677',
  'wbp_cons_2024/v2.report.json':
    '35606ac97d1d02a6efea84cfe9ffeea4c1bcc56a0fe8a288a160d23cd8d2c51b',
  'wbp_si_2024/v2.candidates.json':
    '1be7c0f8a2894d3d1b22265ebaac0dabfe326f31c664c7c4b4fb4dabcc730481',
  'wbp_si_2024/v2.json': 'f662aeab34c959de245172cf4eff8bb7f48362ef1f28d50a0395f492a3e849e0',
  'wbp_si_2024/v2.report.json': 'c96595b15ed514ad1867702ece6388ed35414ad0c72defb4a76c269d511208f3',
};

// The 13 files of TC-R1-16-03 (v1, kp_si_2023, open-points.json).
const OLD_FILES = Object.keys(HASHES).sort();

// The 22 files of drives/ after R1-61.
const PATHS = [
  ...OLD_FILES,
  ...['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'].flatMap((code) =>
    ['v2.candidates.json', 'v2.json', 'v2.report.json'].map((name) => `${code}/${name}`),
  ),
].sort();

const ALL_HASHES: Record<string, string> = { ...HASHES, ...V2_HASHES };

// Each file under drives/, relative to drives/, with / as separator, sorted.
function driveFiles(): string[] {
  const root = join(repoRoot, DRIVES);
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(root.length + 1)
        .split('\\')
        .join('/'),
    )
    .sort();
}

function hashOf(file: string): string {
  return createHash('sha256')
    .update(readFileSync(join(repoRoot, DRIVES, file)))
    .digest('hex');
}

describe('TC-R1-16-03 the files of drives/ do not change', () => {
  it('TC-R1-16-03 the files of drives/ do not change', () => {
    const files = driveFiles();
    // An item that adds or changes a file of drives/ (for example R1-61 adds v2.json files) also
    // updates the hashes and the count below in the same change.
    expect(files).toStrictEqual(PATHS);
    expect(files).toHaveLength(22);
    for (const file of files) {
      expect({ file, hash: hashOf(file) }).toStrictEqual({ file, hash: ALL_HASHES[file] });
    }
  });
});

// R1-69 (lead decision L6): the zero-fee fixtures are synthetic test drives; no published file of
// drives/ changes (the same check as TC-R1-16-03). TC-R1-69-39: the full run of the item is its
// gate; this test carries its ID.
describe('TC-R1-69-37 the files of drives/ do not change', () => {
  it('TC-R1-69-37, TC-R1-69-39 no published drive file is edited; the full run is the gate', () => {
    const files = driveFiles();
    expect(files).toStrictEqual(PATHS);
    expect(files).toHaveLength(22);
    for (const file of files) {
      expect({ file, hash: hashOf(file) }).toStrictEqual({ file, hash: ALL_HASHES[file] });
    }
  });
});

describe('TC-R1-61-65 the v1 files are byte-for-byte unchanged', () => {
  it('TC-R1-61-65 the v1 files are byte-for-byte unchanged', () => {
    expect(OLD_FILES).toHaveLength(13);
    for (const file of OLD_FILES) {
      expect({ file, hash: hashOf(file) }).toStrictEqual({ file, hash: HASHES[file] });
    }
    expect(driveFiles()).toStrictEqual(PATHS);
    expect(PATHS).toHaveLength(22);
    expect(Object.keys(ALL_HASHES).sort()).toStrictEqual(PATHS);
    expect(
      readdirSync(join(repoRoot, DRIVES, 'kp_si_2023')).filter((name) => name.startsWith('v2')),
    ).toStrictEqual([]);
  });
});

// R1-87 (lead decision L6): the key `rules.profileAreas` and its master-code check change no file
// of drives/ (the same check as TC-R1-16-03). The report files of the candidate runs are part of
// the list.
describe('TC-R1-87-43 the files of drives/ do not change', () => {
  it('TC-R1-87-43 no file of drives/ is added or edited', () => {
    const files = driveFiles();
    expect(files).toStrictEqual(PATHS);
    expect(files).toHaveLength(22);
    for (const file of files) {
      expect({ file, hash: hashOf(file) }).toStrictEqual({ file, hash: ALL_HASHES[file] });
    }
  });
});
