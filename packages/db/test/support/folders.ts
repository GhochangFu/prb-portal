// A copy of a real migration folder with extra or edited files, for the tests. The copy is in a
// new directory under the system temp directory.
// R1-06: a folder with `only` and without 0006_audit_redaction gives a state before 0006. There,
// the runner query (auditTriggerProblems) reports audit_record_change: redaction_list_changed and
// the function audit_trigger_problems() of 0005 or older does not; the runner does not fail on it
// (redactionRequired is false). States before 0006: stateU and stateP (@prb/test-world and
// summary-migrate.test.ts), the folders up to 0004 or 0005 of delete-guard-runner.test.ts, and
// the start states of audit-default-rights, notification-log and summary-migrate tests.
import { copyFile, cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FOLDERS = {
  central: fileURLToPath(new URL('../../migrations/central/', import.meta.url)),
  drive: fileURLToPath(new URL('../../migrations/drive/', import.meta.url)),
};

export interface FolderEdit {
  name: string; // the file name without .sql
  change(sql: string): string;
}

export async function testFolder(
  kind: 'central' | 'drive',
  extra: Record<string, string>,
  edit?: FolderEdit,
  options?: { only?: readonly string[] }, // the real files to copy (names without .sql)
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `prb-migrations-${kind}-`));
  if (options?.only === undefined) {
    await cp(FOLDERS[kind], dir, { recursive: true });
  } else {
    for (const name of options.only) {
      await copyFile(join(FOLDERS[kind], `${name}.sql`), join(dir, `${name}.sql`));
    }
  }
  for (const [name, sqlText] of Object.entries(extra)) {
    await writeFile(join(dir, `${name}.sql`), sqlText);
  }
  if (edit !== undefined) {
    const file = join(dir, `${edit.name}.sql`);
    await writeFile(file, edit.change(await readFile(file, 'utf8')));
  }
  return dir;
}
