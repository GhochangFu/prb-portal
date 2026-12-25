// R1-114 (design §5.1, §16): only packages/notify reads the saved messages, and only the admin
// group of the API uses the read. TC-R1-05-58 of notify-boundaries.test.ts checks the table name
// and the dynamic SQL.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const READ = 'searchMessages';
const SERVICE = 'apps/api/src/messages/messages.service.ts';

// The .ts and .tsx files of the sources of each app and package, with / as separator.
function sources(): string[] {
  return ['apps', 'packages'].flatMap((group) =>
    readdirSync(join(repoRoot, group)).flatMap((name) =>
      ['src', 'app', 'lib', 'components']
        .map((dir) => join(repoRoot, group, name, dir))
        .filter((dir) => existsSync(dir))
        .flatMap((dir) =>
          readdirSync(dir, { recursive: true, encoding: 'utf8' })
            .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
            .map((file) => relative(repoRoot, join(dir, file)).split('\\').join('/')),
        ),
    ),
  );
}

const text = (file: string): string => readFileSync(join(repoRoot, file), 'utf8');

describe('the read of the saved messages', () => {
  it('TC-R1-114-41 only the message search of the admin group uses the read', () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(100);
    const users = files
      .filter((file) => !file.startsWith('packages/notify/src/'))
      .filter((file) => new RegExp(`\\b${READ}\\b`).test(text(file)));
    expect(users).toEqual([SERVICE]);

    // Only 1 file of the notify package selects a message text: the read.
    const readers = files.filter(
      (file) =>
        file.startsWith('packages/notify/src/') &&
        /from\s+public\.notification_log/.test(text(file)) &&
        text(file).includes('message_text'),
    );
    expect(readers).toEqual([
      'packages/notify/src/log-store.ts',
      'packages/notify/src/message-search.ts',
    ]);
    expect(text('packages/notify/src/log-store.ts')).not.toMatch(
      /select[^`]*message_text[^`]*from/,
    );

    // The module is in the admin group only.
    const groups = text('apps/api/src/groups.ts');
    const [candidate = '', admin = ''] = groups.split('  admin: [');
    expect(admin).toContain('MessagesModule');
    expect(candidate.split('  candidate: [')[1]).not.toContain('MessagesModule');
  });
});

describe('the documents of the message search', () => {
  it('TC-R1-114-42 the README, the design and the security report have the search as built', () => {
    const readme = text('README.md');
    const part = readme.split('### The search of the saved messages')[1]?.split('\n### ')[0] ?? '';
    for (const word of [
      'POST /admin/v1/messages/search',
      '`message.search`',
      '60 seconds',
      '`shown`',
      '`code_live`',
      '`not_saved`',
      'audit event',
    ]) {
      expect(part, word).toContain(word);
    }
    expect(readme).toMatch(/^\| `message\.search` .*`super_admin`, `prb_admin`, `prb_user` *\|$/m);
    expect(readme).toMatch(/^\| `\/messages` /m);

    const design = text('docs/superpowers/specs/2026-12-05-prb-portal-design.md');
    const section = (n: string) => design.split(`\n## ${n}. `)[1]?.split('\n## ')[0] ?? '';
    for (const role of ['Super admin', 'PRB user', 'PRB admin']) {
      const row = section('10')
        .split('\n')
        .find((line) => line.startsWith(`| ${role} `));
      expect(row, role).toContain('R1-114');
    }
    expect(section('16')).toMatch(/The only exception to the\s+rule above is the message search/);
    expect(section('18')).toContain('message.search');

    const row = text('docs/security/2026-12-r1-35-security-test.md')
      .split('\n')
      .find((line) => line.startsWith('| Staff search of the messages'));
    expect(row).toContain('TC-R1-114-');
    expect(row).not.toContain('Not built');
  });
});
