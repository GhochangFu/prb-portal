// R1-10 (design §8.2, §8.3, §16): the committed files of `drives/` hold no secret, no SQL text,
// no procedure name and no personal data, and the CI secret scan and Prettier cover them as
// planned. The scan reads each file of `drives/` that exists, at each level of folders.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

const DRIVES = 'drives';

const SECRET_KEY = /password|secret|token|apikey|checksumkey|connectionstring|procedure|sql/i;
const SQL_TEXT = /\b(select|insert|update|delete|exec)\b.*\b(from|into|set)\b/i;
const PROCEDURE = /Get_Validate/;
const MOBILE = /^[6-9][0-9]{9}$/;

// Each file of drives/, relative to the repository root, with / as separator.
function driveFiles(): string[] {
  return readdirSync(join(repoRoot, DRIVES), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

function jsonOf(file: string): unknown {
  return JSON.parse(readFileSync(join(repoRoot, file), 'utf8'));
}

interface Leaf {
  path: string;
  value: unknown;
}

// Each key (with its path) and each value that is not an object or an array.
function walk(value: unknown, path = ''): { keys: Leaf[]; leaves: Leaf[] } {
  if (Array.isArray(value)) {
    const parts = value.map((item: unknown, index) => walk(item, `${path}[${String(index)}]`));
    return {
      keys: parts.flatMap((part) => part.keys),
      leaves: parts.flatMap((part) => part.leaves),
    };
  }
  if (typeof value === 'object' && value !== null) {
    const parts = Object.entries(value).map(([key, item]) => {
      const inner = walk(item, `${path}.${key}`);
      return { keys: [{ path, value: key }, ...inner.keys], leaves: inner.leaves };
    });
    return {
      keys: parts.flatMap((part) => part.keys),
      leaves: parts.flatMap((part) => part.leaves),
    };
  }
  return { keys: [], leaves: [{ path, value }] };
}

interface Step {
  run?: string;
}
interface Workflow {
  jobs: Record<string, { steps?: Step[] }>;
}

describe('the committed files of drives/', () => {
  it('TC-R1-10-36 (scan) no file of drives/ has a key of a secret, SQL text or a procedure name', () => {
    const files = driveFiles();
    // Only JSON files: the scan reads each of them.
    expect(files.filter((file) => !file.endsWith('.json'))).toEqual([]);
    expect(files).toEqual(
      expect.arrayContaining([
        'drives/open-points.json',
        'drives/kp_si_2023/v1.json',
        'drives/kp_cons_2024/v1.json',
        'drives/wbp_si_2024/v1.json',
        'drives/wbp_cons_2024/v1.json',
      ]),
    );
    for (const file of files) {
      const { keys, leaves } = walk(jsonOf(file));
      expect(keys.length, file).toBeGreaterThan(0);
      const secretKeys = keys.filter((key) => SECRET_KEY.test(String(key.value)));
      expect(secretKeys, file).toEqual([]);
      const texts = leaves.filter(
        (leaf) =>
          typeof leaf.value === 'string' &&
          (SQL_TEXT.test(leaf.value) || PROCEDURE.test(leaf.value)),
      );
      expect(texts, file).toEqual([]);
    }
  });

  it('TC-R1-10-36 (scan) the CI secret scan covers drives/', () => {
    const files = driveFiles();
    const config = readFileSync(join(repoRoot, '.gitleaks.toml'), 'utf8');
    const entries = [...config.matchAll(/'''([^']*)'''/g)].map((match) => match[1] ?? '');
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry).not.toContain('drives');
      const pattern = new RegExp(entry);
      expect(
        files.filter((file) => pattern.test(file)),
        entry,
      ).toEqual([]);
    }
    const ignored = readFileSync(join(repoRoot, '.gitleaksignore'), 'utf8').split('\n');
    expect(ignored.filter((line) => line.includes('drives/'))).toEqual([]);

    const workflow = parse(
      readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8'),
    ) as Workflow;
    const runs = (workflow.jobs['secret-scan']?.steps ?? [])
      .map((step) => step.run ?? '')
      .filter((run) => run.includes('gitleaks'));
    expect(runs).toHaveLength(1);
    // The whole repository (each commit of the history), not a part of it.
    expect(runs[0]).toContain('-v "$PWD:/repo"');
    expect(runs[0]).toMatch(/ detect --source \/repo( |$)/);
    expect(runs[0]).not.toContain('--no-git');
  });

  it('TC-R1-10-36 (format) the generated files of drives/ are in .prettierignore, the hand-written files are not', () => {
    const lines = readFileSync(join(repoRoot, '.prettierignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim());
    const driveLines = lines.filter(
      (line) => line.startsWith('drives') || line.startsWith('/drives'),
    );
    expect(driveLines.sort()).toEqual(['drives/*/*.candidates.json', 'drives/*/*.report.json']);
  });

  it('TC-R1-10-27 (files) no committed candidate has a key aadhaar, and no value looks like a mobile number or an e-mail address', () => {
    const files = driveFiles().filter((file) => file.endsWith('.candidates.json'));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const { keys, leaves } = walk(jsonOf(file));
      expect(
        keys.filter((key) => /aadhaar/i.test(String(key.value))),
        file,
      ).toEqual([]);
      const personal = leaves.filter(
        (leaf) =>
          (typeof leaf.value === 'string' || typeof leaf.value === 'number') &&
          (MOBILE.test(String(leaf.value)) ||
            (typeof leaf.value === 'string' && leaf.value.includes('@'))),
      );
      expect(personal, file).toEqual([]);
    }
  });
});
