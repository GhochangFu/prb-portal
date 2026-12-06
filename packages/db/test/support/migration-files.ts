// The names of the migration files of one folder, without .sql, in byte order.
import { readdirSync } from 'node:fs';

export function fileNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.slice(0, -'.sql'.length))
    .sort();
}
