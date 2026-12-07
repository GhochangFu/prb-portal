// R1-04: the migration files 0003_outbox_summary. The trigger functions make no SQL text at run
// time, and the files of R1-02 and R1-03 are not edited.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const MIGRATIONS = join(repoRoot, 'packages/db/migrations');
const FILES_0003 = ['central/0003_outbox_summary.sql', 'drive/0003_outbox_summary.sql'];
const FUNCTIONS = ['summary_version_set', 'summary_outbox_write'];

// The SHA-256 of the files 0001 and 0002 on the branch main after R1-03, and of the files 0003 on
// the branch main after R1-04 (git show origin/main:<path>). The test job of CI has no history, so
// the values are written here. A change of an applied file is a new file (for example the drive
// file 0004, R1-04 Q6 answer (2026-12-07)).
const MAIN_CHECKSUMS: Record<string, string> = {
  'central/0001_platform.sql': '0036f7420c469ec785cc230a4f1e00dc60b307577c0feab3fea02b2fe115e57f',
  'central/0002_audit_log.sql': '9282187d52ff0cb9e61fb8d05cb95225d991ff99e6fca017e061788e9a0aec89',
  'central/0003_outbox_summary.sql':
    '98ed15282c194754b7a44f42fde10f01134ca07062c07f18efb44bed01c14b3a',
  'drive/0001_standard_schema.sql':
    '2b844cea15854e20212fe8a2196fadb55909bb5b2fd8900e8a173417e5d72271',
  'drive/0002_audit_log.sql': '25d30ecde3d89e58dee994a11a0604f544c4b862bf608638e1f209ef8a1ea420',
  'drive/0003_outbox_summary.sql':
    '35da410a4a805158f9b2d8f9758ca8d8e8e29a2f35ea888c4b34c62620c536a1',
};

// The text between the first 2 `$$` after `create function <name>(`.
function bodyOf(text: string, name: string): string {
  const start = text.indexOf(`create function ${name}(`);
  if (start < 0) return '';
  const open = text.indexOf('$$', start);
  const close = text.indexOf('$$', open + 2);
  if (open < 0 || close < 0) return '';
  return text.slice(open + 2, close);
}

describe('the migration files of R1-04', () => {
  it('TC-R1-04-70 (migrations) the trigger functions have no dynamic SQL', () => {
    for (const file of FILES_0003) {
      expect(existsSync(join(MIGRATIONS, file)), file).toBe(true);
    }
    const drive = readFileSync(join(MIGRATIONS, 'drive/0003_outbox_summary.sql'), 'utf8');
    for (const name of FUNCTIONS) {
      const body = bodyOf(drive, name);
      expect(body, name).toMatch(/\bbegin\b/);
      expect(body, name).not.toMatch(/\bexecute\b/i);
      expect(body, name).not.toMatch(/\bformat\s*\(/i);
    }

    const all = ['central', 'drive'].flatMap((kind) =>
      readdirSync(join(MIGRATIONS, kind)).map((name) => `${kind}/${name}`),
    );
    for (const file of all) {
      const text = readFileSync(join(MIGRATIONS, file), 'utf8');
      expect(text, file).not.toContain('eslint-disable');
      expect(text, file).not.toContain('nosemgrep');
    }

    for (const [file, checksum] of Object.entries(MAIN_CHECKSUMS)) {
      const bytes = readFileSync(join(MIGRATIONS, file));
      expect(createHash('sha256').update(bytes).digest('hex'), file).toBe(checksum);
    }
  });
});
