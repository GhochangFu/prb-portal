// R1-108 (design §16): the recorder is the only app with the login prb_recorder. It has no owner
// login, no HTTP server, no Redis and no e-mail, and no other app has its login or its code.
import { describe, expect, it } from 'vitest';
import { literalTexts, repoFiles, treeOf } from './security-sources.js';
import { text } from './sources.js';

const APP_FILES = repoFiles('apps/recorder/src');
const OWN_FILES = [...APP_FILES, 'apps/recorder/package.json', 'apps/recorder/Dockerfile'];
// The part of the package that runs in this process.
const PACKAGE_FILES = [
  'packages/drive-config/src/recorder-entry.ts',
  ...repoFiles('packages/drive-config/src/recorder'),
];

// Each word in small letters: the search does not look at the case.
const OWNER_WORDS = ['migration_database_url', 'createdrivedatabase', '@prb/db'];
const SERVER_WORDS = ['createserver', 'listen(', 'expose '];
const QUEUE_AND_MAIL_WORDS = ['redis', 'bullmq', 'smtp', 'email', 'zeptomail', '@prb/notify'];

const wordsOf = (source: string, words: readonly string[]): string[] =>
  words.filter((word) => source.toLowerCase().includes(word));

// Each module that a file imports from @prb/drive-config.
const driveConfigNames = (file: string): string[] =>
  literalTexts(treeOf(file)).filter((name) => name.startsWith('@prb/drive-config'));

describe('the boundaries of apps/recorder', () => {
  it('TC-R1-108-81 (sources) the app has no owner login, no server and no queue', () => {
    expect(APP_FILES).toEqual(
      ['app', 'config', 'logger', 'main', 'telemetry'].map(
        (name) => `apps/recorder/src/${name}.ts`,
      ),
    );
    for (const file of OWN_FILES) {
      const words = [...OWNER_WORDS, ...SERVER_WORDS, ...QUEUE_AND_MAIL_WORDS];
      expect(wordsOf(text(file), words), file).toEqual([]);
    }
    const names = APP_FILES.flatMap(driveConfigNames);
    expect([...new Set(names)]).toEqual(['@prb/drive-config/recorder']);
  });

  it('TC-R1-108-81 (dependencies) the app has an exact list of dependencies', () => {
    const { dependencies } = JSON.parse(text('apps/recorder/package.json')) as {
      dependencies: Record<string, string>;
    };
    // @prb/http gives only the logger: its entry with the HTTP code is not used.
    expect(Object.keys(dependencies)).toEqual([
      '@opentelemetry/api',
      '@prb/config',
      '@prb/drive-config',
      '@prb/http',
      '@prb/telemetry',
      'pino',
    ]);
    const http = APP_FILES.flatMap((file) => literalTexts(treeOf(file))).filter((name) =>
      name.startsWith('@prb/http'),
    );
    expect(new Set(http)).toEqual(new Set(['@prb/http/logger']));
  });

  it('TC-R1-108-123 (sources) the recorder of the package names no queue and no e-mail setting', () => {
    expect(PACKAGE_FILES.length).toBeGreaterThan(4);
    for (const file of PACKAGE_FILES) {
      expect(wordsOf(text(file), [...SERVER_WORDS, ...QUEUE_AND_MAIL_WORDS]), file).toEqual([]);
    }
  });

  it('TC-R1-108-81 (secret) no other app has the login or the code of the recorder', () => {
    const files = repoFiles(
      ...['apps/api', 'apps/worker', 'apps/otp', 'apps/portal'],
      ...['app', 'lib', 'components'].map((folder) => `apps/console/${folder}`),
    ).filter((file) => /\.[cm]?[jt]sx?$|Dockerfile$|package\.json$/.test(file));
    expect(files.length).toBeGreaterThan(300);
    for (const app of ['api', 'worker', 'otp', 'portal', 'console']) {
      expect(files.some((file) => file.startsWith(`apps/${app}/`))).toBe(true);
    }
    const found = files.filter((file) =>
      /RECORDER_DATABASE_URL|@prb\/drive-config\/recorder/.test(text(file)),
    );
    // The audit acceptance test (R1-36) runs the recorder. It is a test, not a part of the API.
    expect(found).toEqual(['apps/api/test/audit-acceptance-recorder.test.ts']);
  });

  it('TC-R1-108-81 (checks) the search finds a word in each case', () => {
    expect(wordsOf('import { Redis } from "ioredis"', QUEUE_AND_MAIL_WORDS)).toEqual(['redis']);
    expect(wordsOf('process.env.EMAIL_FROM', QUEUE_AND_MAIL_WORDS)).toEqual(['email']);
    expect(wordsOf('server.listen(3000)', SERVER_WORDS)).toEqual(['listen(']);
    expect(wordsOf('MIGRATION_DATABASE_URL', OWNER_WORDS)).toEqual(['migration_database_url']);
  });
});
