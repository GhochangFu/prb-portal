// R1-174: each check of a stored file in the API also finds a PDF that needs a password.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

describe('the sources of the check of a stored file', () => {
  it('TC-R1-174-11 the API uses checkStoredFile, never checkStoredBytes', () => {
    const root = join(repoRoot, 'apps/api/src');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
    const using = (name: string): string[] =>
      files
        .filter(({ text }) => text.includes(name))
        .map(({ file }) => file)
        .sort();
    expect(using('checkStoredBytes')).toEqual([]);
    expect(using('checkStoredFile')).toEqual([
      'application/earlier-documents.service.ts',
      'application/file-upload.ts',
    ]);
  });
});
