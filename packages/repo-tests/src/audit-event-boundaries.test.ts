// Design §5.1: a module does not write the tables of another module. The audit_event row of a
// change is written by withAudit of @prb/audit; no other source file inserts into audit_event
// (gate finding of the owner review of #36 on `drive-config record`).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.next']);
// packages/test-world seeds test data with past audit rows; it is test support, not a module.
const ALLOWED = ['packages/audit/src/', 'packages/test-world/src/'];
const INSERT_EVENT = /insert\s+into\s+("?public"?\s*\.\s*)?"?audit_event\b/i;

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) out.push(...listFiles(join(dir, entry.name)));
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** The source files of packages/*\/src and apps/*\/src (no tests). */
function sourceFiles(): string[] {
  const files: string[] = [];
  for (const top of ['packages', 'apps']) {
    for (const entry of readdirSync(join(repoRoot, top), { withFileTypes: true })) {
      const dir = join(repoRoot, top, entry.name, 'src');
      if (entry.isDirectory() && existsSync(dir)) files.push(...listFiles(dir));
    }
  }
  return files;
}

describe('TC-R1-10-39 (boundary) the audit_event row comes from withAudit', () => {
  it('TC-R1-10-39 (boundary) the pattern finds each form of the insert', () => {
    for (const text of [
      'insert into audit_event (actor_id)',
      'INSERT INTO public.audit_event',
      'insert into "public"."audit_event"',
      'insert  into\n  audit_event',
    ]) {
      expect(text).toMatch(INSERT_EVENT);
    }
    for (const text of ['insert into audit_change', 'select * from audit_event']) {
      expect(text).not.toMatch(INSERT_EVENT);
    }
  });

  it('TC-R1-10-39 (boundary) only packages/audit/src (and the test seed) inserts into audit_event', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);
    const writers = files
      .filter((file) => INSERT_EVENT.test(readFileSync(file, 'utf8')))
      .map((file) => relative(repoRoot, file).split('\\').join('/'));
    expect(writers.length).toBeGreaterThan(0);
    expect(writers.filter((file) => !ALLOWED.some((dir) => file.startsWith(dir)))).toEqual([]);
  });
});
