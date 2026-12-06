// A copy of a real migration folder of @prb/db with extra or edited files, for the tests. The copy
// is in a new directory under the system temp directory.
import { copyFile, cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// The package @prb/db has its migration folders next to dist/.
const DB_ROOT = join(dirname(createRequire(import.meta.url).resolve('@prb/db')), '..');
const FOLDERS = {
  central: join(DB_ROOT, 'migrations', 'central'),
  drive: join(DB_ROOT, 'migrations', 'drive'),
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
