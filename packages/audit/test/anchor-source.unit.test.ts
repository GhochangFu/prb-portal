// R1-41: the anchor code has no dynamic SQL (design 16) and no call that removes or changes an
// object of the write-once store (design 14.4). The test reads the source files.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const WORKER_SRC = fileURLToPath(new URL('../../../apps/worker/src/', import.meta.url));
const AUDIT_FILES = [
  'anchors.ts',
  'json-read.ts',
  'jobs/anchor.ts',
  'jobs/store-check.ts',
  'chain-check.ts',
  'jobs/chain-check.ts',
];
const FORBIDDEN = [
  'sql.raw',
  'sql.id',
  'sql.ref',
  'sql.table',
  'sql.lit',
  'DeleteObject',
  'PutObjectRetention',
  'PutObjectLegalHold',
  'BypassGovernanceRetention',
];
// A URL with a user and a password, or an AWS access key ID (TC-R1-41-15).
const CREDENTIAL_URL = /:\/\/[^\s/:@'"`]+:[^\s/@'"`]+@/;
const ACCESS_KEY_ID = /\b(AKIA|ASIA)[0-9A-Z]{16}\b/;
const NAMES = new Set(['table', 'database', 'ref.database', 'options.table']);
// A sql template: from sql` or sql<...>` to the next backtick.
const TEMPLATE = /\bsql(?:<[^`]*?>)?`([^`]*)`/g;
const VALUE = /\$\{([^}]*)\}/g;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe('anchor source', () => {
  it('TC-R1-41-19 the anchor code has no dynamic SQL and no call that removes or changes an object', () => {
    const audit = AUDIT_FILES.map((file) => ({
      file,
      text: readFileSync(join(SRC, file), 'utf8'),
    }));
    const worker = filesUnder(WORKER_SRC).map((file) => ({
      file,
      text: readFileSync(file, 'utf8'),
    }));
    expect(worker.length).toBeGreaterThan(0);

    for (const { file, text } of [...audit, ...worker]) {
      for (const word of FORBIDDEN) expect(text, `${file}: ${word}`).not.toContain(word);
    }

    let templates = 0;
    for (const { file, text } of audit) {
      for (const template of text.matchAll(TEMPLATE)) {
        templates += 1;
        const body = template[1] ?? '';
        for (const value of body.matchAll(VALUE)) {
          const expression = (value[1] ?? '').trim();
          const before = body.slice(0, value.index).trimEnd();
          const where = `${file}: \${${expression}}`;
          if (NAMES.has(expression)) {
            // Only as a value after = in a where clause.
            expect(before.endsWith('='), where).toBe(true);
            expect(/\bwhere\b/i.test(before), where).toBe(true);
          }
          expect(/\b(from|join|into)$/i.test(before), where).toBe(false);
          expect(before.endsWith('public.'), where).toBe(false);
        }
      }
    }
    expect(templates).toBeGreaterThan(5);

    const anchor = audit.find((entry) => entry.file === 'jobs/anchor.ts')?.text ?? '';
    expect(anchor).toContain('from public.audit_event t');
    expect(anchor).toContain('from public.audit_change t');
  });

  it('TC-R1-41-15 (source) the anchor code has no S3 key and no URL with a user and a password', () => {
    for (const file of AUDIT_FILES) {
      const text = readFileSync(join(SRC, file), 'utf8');
      expect(text, file).not.toMatch(CREDENTIAL_URL);
      expect(text, file).not.toMatch(ACCESS_KEY_ID);
      expect(text, file).not.toMatch(/secretAccessKey\s*[:=]\s*['"`]/);
    }
  });
});
