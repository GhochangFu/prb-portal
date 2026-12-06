// A copy of a real migration folder with extra or edited files, for the tests. The copy is in a
// new directory under the system temp directory.
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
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
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `prb-migrations-${kind}-`));
  await cp(FOLDERS[kind], dir, { recursive: true });
  for (const [name, sqlText] of Object.entries(extra)) {
    await writeFile(join(dir, `${name}.sql`), sqlText);
  }
  if (edit !== undefined) {
    const file = join(dir, `${edit.name}.sql`);
    await writeFile(file, edit.change(await readFile(file, 'utf8')));
  }
  return dir;
}
