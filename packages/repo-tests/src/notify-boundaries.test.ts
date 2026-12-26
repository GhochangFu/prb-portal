// R1-05 (design 5.1, 16): a module never reads the tables of another module. Only the code of
// packages/notify/src uses the table notification_log, and that code builds no dynamic SQL.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const TABLE = 'notification_log';
const NOTIFY_SOURCE = 'packages/notify/src/';
const FORBIDDEN = [
  'sql.raw',
  'sql.lit',
  'sql.id',
  'sql.ref',
  'sql.table',
  '.unsafe(',
  'eslint-disable',
  'nosemgrep',
];

// The .ts files (not .test.ts) of each folder `src` of apps/* and packages/*, relative to the
// repository root, with / as separator.
function sourceFiles(): string[] {
  const files: string[] = [];
  for (const group of ['apps', 'packages']) {
    for (const name of readdirSync(join(repoRoot, group))) {
      const src = join(repoRoot, group, name, 'src');
      if (!existsSync(src)) continue;
      for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
        if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
        files.push(relative(repoRoot, join(src, file)).split('\\').join('/'));
      }
    }
  }
  return files;
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// Lead change L9 (owner decision O5): the trigger check of the migration runner names the table
// for its exception of the row audit. It reads only the catalog (pg_class, pg_trigger), never the
// rows of the table.
const TRIGGER_CHECK = 'packages/db/src/audit-triggers.ts';

describe('the users of the table notification_log', () => {
  it('TC-R1-05-58 (boundary) only packages/notify/src uses notification_log', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);
    const outside = files.filter(
      (file) => !file.startsWith(NOTIFY_SOURCE) && text(file).includes(TABLE),
    );
    expect(outside).toEqual([TRIGGER_CHECK]);
    const check = text(TRIGGER_CHECK).toLowerCase();
    for (const use of [
      `from ${TABLE}`,
      `from public.${TABLE}`,
      `into ${TABLE}`,
      `into public.${TABLE}`,
      `update ${TABLE}`,
      `join ${TABLE}`,
    ]) {
      expect(check.includes(use), use).toBe(false);
    }
    // Each line with the name is a comment or a compare with the catalog name (relname).
    for (const line of check.split('\n').filter((l) => l.includes(TABLE))) {
      expect(line.trimStart().startsWith('//') || line.includes('relname'), line).toBe(true);
    }
    const notify = files.filter((file) => file.startsWith(NOTIFY_SOURCE));
    expect(notify.filter((file) => text(file).includes(TABLE)).length).toBeGreaterThanOrEqual(1);
    const forbidden = notify.flatMap((file) =>
      FORBIDDEN.filter((word) => text(file).includes(word)).map((word) => `${file}: ${word}`),
    );
    expect(forbidden).toEqual([]);
  });
});

// The .ts files (not .test.ts) of 1 folder of the repository, relative to the repository root.
function filesOf(dir: string): string[] {
  const root = join(repoRoot, dir);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map((file) => `${dir}/${file.split('\\').join('/')}`);
}

// The parts of @prb/notify that send a message or read a sent job. Only the worker uses them.
const SEND_PARTS = [
  'createAdapters',
  'createFakeSmsAdapter',
  'createMemoryEmailAdapter',
  'createSmtpEmailAdapter',
  'startNotificationWorker',
  'createNotificationProcessor',
  'createNotificationLogStore',
  'decryptJobPayload',
];

// The names of @prb/notify that a file of apps/api/src can import (item plan P4, S9).
const API_USES = [
  'loadOtpConfig',
  'createOtpService',
  'createNotifier',
  'openNotificationQueue',
  'normalizeRecipient',
  'maskRecipient',
  'ipLimitKey',
  'windowNumber',
  'OtpConfig',
  // The runtime of the candidate group (R1-06): the types of the services and the empty
  // directory of the decoy (planner decision P8).
  'Channel',
  'OtpService',
  'Notifier',
  'createEmptyRecipientDirectory',
  // The registration (R1-06): the error of normalizeRecipient becomes 400.
  'NotifyError',
  // The contact change (R1-06): the body rule @IsIn(CHANNELS) of the channel.
  'CHANNELS',
  // The staff password reset (changed by R1-45): the staff directory of the admin group.
  'RecipientDirectory',
  // The codes of a contact change request (R1-105): the paired code service. It sends nothing.
  'createPairedCodeService',
  'pairAccountKey',
  'PAIR_COOLDOWN_SECONDS',
  'PairTarget',
  'PairedCodeService',
  // The message page of the admin group (R1-114): the read that hides a live code.
  'MESSAGE_OBJECT_TYPE',
  'searchMessages',
  'SavedMessage',
];

// A named import of @prb/notify, with single quotes.
const NAMED_NOTIFY_IMPORT = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'@prb\/notify';/g;

describe('the OTP service and the worker', () => {
  it('TC-R1-05-76 the OTP service only adds jobs, the worker sends, and the API has no OTP code', () => {
    const otp = filesOf('apps/otp/src');
    const api = filesOf('apps/api/src');
    const worker = filesOf('apps/worker/src');
    expect(otp.length).toBeGreaterThanOrEqual(5);
    expect(otp.filter((file) => text(file).includes('@prb/notify')).length).toBeGreaterThan(0);

    // No file of apps/otp/src and apps/api/src names a send part.
    const sendUses = [...otp, ...api].flatMap((file) =>
      SEND_PARTS.filter((name) => text(file).includes(name)).map((name) => `${file}: ${name}`),
    );
    expect(sendUses).toEqual([]);

    const pkg = JSON.parse(text('apps/otp/package.json')) as Record<
      string,
      Record<string, string> | undefined
    >;
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const names = Object.keys(pkg[field] ?? {});
      for (const name of ['nodemailer', 'pg', '@prb/db', '@prb/audit']) {
        expect(names, `${field}: ${name}`).not.toContain(name);
      }
    }

    // Only apps/worker starts the notification worker and makes the adapters.
    for (const name of ['startNotificationWorker(', 'createAdapters(']) {
      const users = [...otp, ...api, ...worker].filter((file) => text(file).includes(name));
      expect(users.length, name).toBeGreaterThan(0);
      expect(
        users.filter((file) => !file.startsWith('apps/worker/src/')),
        name,
      ).toEqual([]);
    }

    // The API (candidate group, owner answer Q1) uses only the named exports of API_USES.
    expect(api.length).toBeGreaterThan(5);
    // Each use of @prb/notify in the code (not in a comment) is a named import with single
    // quotes: another form (a default or namespace import, a re-export, require, a dynamic
    // import, double quotes) fails the test.
    const imported = api.flatMap((file) => {
      const code = codeLinesOf(text(file))
        .map((line) => line.text)
        .join('\n');
      const found = [...code.matchAll(NAMED_NOTIFY_IMPORT)];
      expect(found.length, file).toBe(code.split('@prb/notify').length - 1);
      return found;
    });
    expect(imported.length).toBeGreaterThan(0);
    const names = imported
      .flatMap((match) => (match[1] ?? '').split(','))
      .map(
        (name) =>
          name
            .trim()
            .replace(/^type\s+/, '')
            .split(/\s+as\s+/)[0],
      )
      .filter((name) => name !== '');
    expect(names.filter((name) => !API_USES.includes(name ?? ''))).toEqual([]);
  });
});
