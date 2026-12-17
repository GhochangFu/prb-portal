// R1-43: the code of the window, of the daily summary and of the run rows has no dynamic SQL
// (design 16), no call that removes or changes an object of the write-once store, no statement
// that deletes rows (design 14.3), and the config has no setting that deletes (lead proposal L12).
// The test reads the source files.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const WORKER_SRC = fileURLToPath(new URL('../../../apps/worker/src/', import.meta.url));
const MIGRATION = fileURLToPath(
  new URL('../../db/migrations/central/0029_audit_anchor_run.sql', import.meta.url),
);
const AUDIT_FILES = [
  'anchor-window.ts',
  'anchor-summary.ts',
  'chain-check.ts',
  'jobs/chain-check.ts',
  'jobs/anchor-day.ts',
  'jobs/anchor-run.ts',
  'read/anchor-runs.ts',
];
const FORBIDDEN = [
  'sql.raw',
  'sql.id',
  'sql.ref',
  'sql.table',
  'sql.lit',
  'DeleteObject',
  'DeleteObjects',
  'PutObjectRetention',
  'PutObjectLegalHold',
  'BypassGovernanceRetention',
];
// A statement that deletes rows (any case). `\b`: audit_truncate (a trigger name) is no match.
const DELETING = [/\bdelete\s+from\b/i, /\btruncate\b/i];
const NAMES = new Set(['table', 'database', 'ref.database', 'options.table', 'entry.database']);
// A sql template: from sql` or sql<...>` to the next backtick.
const TEMPLATE = /\bsql(?:<[^`]*?>)?`([^`]*)`/g;
const VALUE = /\$\{([^}]*)\}/g;
// The AUDIT_ settings of main (R1-41), and the setting of this item.
const MAIN_SETTINGS = [
  'AUDIT_S3_BUCKET',
  'AUDIT_S3_ENDPOINT',
  'AUDIT_S3_REGION',
  'AUDIT_S3_ACCESS_KEY_ID',
  'AUDIT_S3_SECRET_ACCESS_KEY',
  'AUDIT_RETENTION_DAYS',
  'AUDIT_LINK_INTERVAL_SECONDS',
  'AUDIT_UNLINKED_MAX_AGE_MINUTES',
];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe('window source', () => {
  it('TC-R1-43-30 the window code has no dynamic SQL, no delete and no setting that deletes', () => {
    const audit = AUDIT_FILES.map((file) => ({
      file,
      text: readFileSync(join(SRC, file), 'utf8'),
    }));
    const worker = filesUnder(WORKER_SRC).map((file) => ({
      file,
      text: readFileSync(file, 'utf8'),
    }));
    const migration = { file: '0029_audit_anchor_run.sql', text: readFileSync(MIGRATION, 'utf8') };
    expect(worker.length).toBeGreaterThan(0);

    for (const { file, text } of [...audit, ...worker, migration]) {
      for (const word of FORBIDDEN) expect(text, `${file}: ${word}`).not.toContain(word);
      for (const pattern of DELETING)
        expect(text, `${file}: ${String(pattern)}`).not.toMatch(pattern);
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
          // A name of a table or a database is only a value (after = or in values (...)).
          if (NAMES.has(expression)) {
            expect(/(=|\(|,)$/.test(before), where).toBe(true);
          }
          expect(/\b(from|join|into|table)$/i.test(before), where).toBe(false);
          expect(before.endsWith('public.'), where).toBe(false);
          expect(before.endsWith('.'), where).toBe(false);
        }
      }
    }
    expect(templates).toBeGreaterThan(5);

    // The settings: the 8 of main and AUDIT_CHECK_WINDOW_DAYS (no retention job, no deletion).
    const config = readFileSync(join(SRC, 'config.ts'), 'utf8');
    const schema = config.slice(config.indexOf('const schema = z.object({'));
    const settings = [...schema.matchAll(/^\s+(AUDIT_[A-Z0-9_]+):/gm)].map((match) => match[1]);
    expect(settings).toEqual([...MAIN_SETTINGS, 'AUDIT_CHECK_WINDOW_DAYS']);
  });
});
