// R1-10 (design §16, C10): only the command `drive-config record` with the migration login creates
// a drive or records a configuration version. The API, OTP and worker sources use at most the
// subpaths `@prb/drive-config/read`, `@prb/drive-config/publish` (R1-29) and
// `@prb/drive-config/draft` (R1-108), and the worker also `@prb/drive-config/alert` (R1-108). None
// of them uses `@prb/drive-config/recorder`. The rule package `@prb/drives` does not use the database.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadConfig } from '@prb/config';
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// The words that only the record code uses.
const FORBIDDEN_WORDS = [
  'recordDriveConfig',
  'runDriveConfigCli',
  'drive_config_version',
  'drive-config record',
  'createDriveDatabase',
  'MIGRATION_DATABASE_URL',
];

// An import of @prb/drive-config without the subpath /read, /publish or /draft (also another subpath).
const FULL_IMPORT = /@prb\/drive-config(?!\/(?:read|publish|draft)['"`])/;
// The worker sends the alerts of the records and the publishes, so it can also import /alert.
const WORKER_FULL_IMPORT = /@prb\/drive-config(?!\/(?:read|publish|draft|alert)['"`])/;

function fullImportOf(file: string): RegExp {
  return file.startsWith('apps/worker/src/') ? WORKER_FULL_IMPORT : FULL_IMPORT;
}

// The route decorators of NestJS and the text in their brackets.
const ROUTE_DECORATOR = /@(?:Controller|Get|Post|Put|Patch|Delete|All|Options|Head)\(([^)]*)\)/g;
const ROUTE_WORDS = /drive-config|config-version/i;

// Each source file (.ts, .tsx, .js, .mjs) under a folder of the repository, with / as separator.
function sourceFiles(dir: string): string[] {
  const root = join(repoRoot, dir);
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(?:ts|tsx|js|mjs)$/.test(name))
    .map((name) => relative(repoRoot, join(root, name)).split('\\').join('/'));
}

function textOf(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// The route paths of each NestJS decorator of a file.
function routePaths(text: string): string[] {
  return [...text.matchAll(ROUTE_DECORATOR)].map((match) => match[1] ?? '');
}

// Each key of a value, at each level.
function keysOf(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => [key, ...keysOf(item)]);
}

// The module name of each static import or export (`from '...'`, `import '...'`) and of each
// dynamic import.
const MODULE_NAME = /\b(?:from|import)\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"`]([^'"`]+)['"`]/g;
const FORBIDDEN_MODULE = /^(?:@prb\/db|@prb\/audit|pg|kysely)(?:\/|$)|^node:/;

// The files that can have SQL of the draft tables (R1-108), in alphabetical order.
const DRAFT_SQL_FILES = [
  'packages/drive-config/src/draft/send.ts',
  'packages/drive-config/src/draft/store.ts',
  'packages/drive-config/src/draft/writers.ts',
  'packages/drive-config/src/recorder/store.ts',
];

const APP_SOURCES = ['apps/api/src', 'apps/otp/src', 'apps/worker/src'];

describe('boundaries of @prb/drives and @prb/drive-config', () => {
  it('TC-R1-10-46 (b) no API, OTP or worker source creates a drive or records a configuration version', () => {
    const files = APP_SOURCES.flatMap(sourceFiles);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = textOf(file);
      for (const word of FORBIDDEN_WORDS) {
        expect(text, `${file}: ${word}`).not.toContain(word);
      }
      expect(text, `${file}: import of @prb/drive-config`).not.toMatch(fullImportOf(file));
    }

    // No route of the API has a path for a configuration version.
    const controllers = sourceFiles('apps/api/src').filter((file) =>
      textOf(file).includes('@Controller('),
    );
    const paths = controllers.flatMap((file) => routePaths(textOf(file)));
    // The scan finds the routes (the meta route of R1-01).
    expect(paths).toContain("'candidate/v1/meta'");
    expect(paths.filter((path) => ROUTE_WORDS.test(path))).toEqual([]);

    // The settings of the API and the worker give no migration login.
    const secret = testPassword('mig');
    const config = loadConfig({
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: 'postgres://u:p@localhost:5432/prb_central',
      REDIS_URL: 'redis://localhost:6379',
      LOG_LEVEL: 'info',
      MIGRATION_DATABASE_URL: `postgres://prb_migrator:${secret}@localhost:5432/prb_central`,
    });
    expect(keysOf(config).filter((key) => /migration/i.test(key))).toEqual([]);
    expect(JSON.stringify(config)).not.toContain(secret);
  });

  it('TC-R1-10-46 (read) the subpath @prb/drive-config/read exports only the 7 read functions', async () => {
    const read: Record<string, unknown> = await import('@prb/drive-config/read');
    expect(Object.keys(read).sort()).toEqual([
      'latestConfigVersion',
      'listPublicDrives',
      'listPublicPdfs',
      'listReadyDrives',
      'listVersionsOfArea',
      'readConfigVersion',
      'withStatementLimit',
    ]);
    expect(typeof read.readConfigVersion).toBe('function');
    expect(typeof read.latestConfigVersion).toBe('function');
    expect(typeof read.listPublicDrives).toBe('function');
    expect(typeof read.listPublicPdfs).toBe('function');
    expect(typeof read.listReadyDrives).toBe('function');
    expect(typeof read.withStatementLimit).toBe('function');
    expect(typeof read.listVersionsOfArea).toBe('function');
  });

  it('TC-R1-29-59 (a, self-check) the import rule allows /read, /publish and /draft and refuses the other entries', () => {
    for (const name of [
      '@prb/drive-config/read',
      '@prb/drive-config/publish',
      '@prb/drive-config/draft',
    ]) {
      for (const quote of ["'", '"', '`']) {
        expect(`import { x } from ${quote}${name}${quote};`, name).not.toMatch(FULL_IMPORT);
      }
    }
    const refused = [
      '@prb/drive-config',
      '@prb/drive-config/test-support',
      '@prb/drive-config/publisher',
      '@prb/drive-config/reader',
      '@prb/drive-config/publish/store',
      '@prb/drive-config/drafts',
      '@prb/drive-config/recorder',
    ];
    for (const name of refused) {
      expect(`import { x } from '${name}';`, name).toMatch(FULL_IMPORT);
      expect(`import { x } from '${name}';`, name).toMatch(WORKER_FULL_IMPORT);
    }
  });

  it('TC-R1-108-05 (self-check) only the worker can import /alert, and no app of the list /recorder', () => {
    const worker = fullImportOf('apps/worker/src/a.ts');
    const alert = "import { x } from '@prb/drive-config/alert';";
    expect(alert).not.toMatch(worker);
    expect(alert).toMatch(fullImportOf('apps/api/src/a.ts'));
    expect(alert).toMatch(fullImportOf('apps/otp/src/a.ts'));
    for (const name of ['read', 'publish', 'draft']) {
      expect(`import { x } from '@prb/drive-config/${name}';`).not.toMatch(worker);
    }
    for (const folder of APP_SOURCES) {
      const rule = fullImportOf(`${folder}/a.ts`);
      expect("import { x } from '@prb/drive-config/recorder';").toMatch(rule);
      expect("import { x } from '@prb/drive-config/alert/store';").toMatch(rule);
    }
  });

  it('TC-R1-29-59 (a) the entries of @prb/drive-config have exact export lists', async () => {
    const read: Record<string, unknown> = await import('@prb/drive-config/read');
    expect(Object.keys(read).sort()).toEqual([
      'latestConfigVersion',
      'listPublicDrives',
      'listPublicPdfs',
      'listReadyDrives',
      'listVersionsOfArea',
      'readConfigVersion',
      'withStatementLimit',
    ]);
    const publish: Record<string, unknown> = await import('@prb/drive-config/publish');
    const names = Object.keys(publish).sort();
    expect(names).toEqual([
      'MARK_CHUNK',
      'RECHECK_EXPORT_BATCH',
      'RECHECK_PAGE_SIZE',
      'RecheckApplicationUnreadable',
      'RecheckPairRefused',
      'RecheckPortInvalid',
      'RecheckSourceUnavailable',
      'RecheckStopped',
      'RecheckVersionUnreadable',
      'approveOfficialPdf',
      'approveRecheck',
      'approveVersion',
      'approverOfRecheck',
      'beatRecheck',
      'collectLate',
      'collectRecheck',
      'compareVersions',
      'draftWritersOf',
      'driveExists',
      'failRecheck',
      'findRecheckExport',
      'finishRecheck',
      'labelsOf',
      'listDriveStates',
      'listVersions',
      'planPublish',
      'prepareVersion',
      'publishFirst',
      'readMarker',
      'readOfficialPdfs',
      'readOpenMarks',
      'readPdfUpload',
      'readRecheck',
      'readRecheckExportItems',
      'readRecheckRun',
      'readVersionConfig',
      'readVersionFile',
      'recheckApproverRefusal',
      'recheckWorks',
      'refuseRecheck',
      'refuseVersion',
      'removeOfficialPdf',
      'runTestCandidates',
      'seatMatrixView',
      'settlePdfUpload',
      'startPdfUpload',
      'startRecheck',
      'versionOrigin',
      'withdrawVersion',
      'writeRecheckItems',
    ]);
    expect(names.filter((name) => /record|insert|create/i.test(name))).toEqual([]);
  });

  it('TC-R1-29-59 (a, sources) only packages/drive-config/src names the publish tables in SQL', () => {
    // The test files are out: they name a table in a migration name or in a check.
    const folders = ['apps', 'packages'].flatMap((group) =>
      readdirSync(join(repoRoot, group)).map((name) => `${group}/${name}/src`),
    );
    const files = folders
      .flatMap(sourceFiles)
      .filter(
        (file) =>
          !file.startsWith('packages/drive-config/src/') &&
          !file.startsWith('packages/db/') &&
          !/\.test\.tsx?$/.test(file),
      );
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      expect(textOf(file), file).not.toMatch(
        /drive_config_publish|drive_config_recheck|drive_config_test_set/,
      );
    }
  });

  it('TC-R1-108-05 (exports) the subpath @prb/drive-config/draft has an exact export list', async () => {
    const draft: Record<string, unknown> = await import('@prb/drive-config/draft');
    const names = Object.keys(draft).sort();
    expect(names).toEqual([
      'DRAFT_LIMITS',
      'acceptResults',
      'applyBasicChange',
      'cancelSend',
      'changedResults',
      'checkDraft',
      'discardDraft',
      'draftBasic',
      'draftOtherParts',
      'draftSeatMatrix',
      'draftWarnings',
      'listDriveAgeDates',
      'listOpenDrafts',
      'moveDraftVersion',
      'readDraft',
      'readDraftFiles',
      'readSend',
      'saveDraft',
      'saveSeatMatrix',
      'sendDraft',
      'startDraft',
    ]);
    expect(names.filter((name) => /record|insert|create/i.test(name))).toEqual([]);
  });

  it('TC-R1-108-05 (entries) the recorder and the alert have own entries', async () => {
    const recorder: Record<string, unknown> = await import('@prb/drive-config/recorder');
    const alert: Record<string, unknown> = await import('@prb/drive-config/alert');
    expect(Object.keys(recorder).sort()).toEqual([
      'RecorderRefused',
      'loadRecorderSettings',
      'openRecorder',
    ]);
    expect(Object.keys(alert).sort()).toEqual(['ALERT_PURPOSE', 'markAlerts', 'pendingAlerts']);
  });

  it('TC-R1-108-05 (sources) only 4 files of packages/drive-config/src have SQL of the draft tables', () => {
    // The name alone is not enough: the audit actions are `drive_config_draft.*`.
    const draftSql = /\b(?:from|into|update|join|table)\s+(?:public\.)?drive_config_draft/i;
    const folders = ['apps', 'packages'].flatMap((group) =>
      readdirSync(join(repoRoot, group)).map((name) => `${group}/${name}/src`),
    );
    const files = folders
      .flatMap(sourceFiles)
      .filter((file) => !file.startsWith('packages/db/') && !/\.test\.tsx?$/.test(file));
    expect(files.length).toBeGreaterThan(50);
    const found = files.filter((file) => draftSql.test(textOf(file))).sort();
    expect(found.filter((file) => !DRAFT_SQL_FILES.includes(file))).toEqual([]);
    // The scan finds the SQL: each file of the list that exists has some.
    expect(found).toEqual(DRAFT_SQL_FILES.filter((file) => files.includes(file)));
    expect(found).toContain('packages/drive-config/src/draft/store.ts');

    // The requests and the alerts: also no name of a table in another package.
    const outside = files.filter((file) => !file.startsWith('packages/drive-config/src/'));
    expect(outside.length).toBeGreaterThan(50);
    for (const file of outside) {
      expect(textOf(file), file).not.toMatch(/drive_config_record_request|drive_config_alert/);
    }
  });

  it('TC-R1-10-07 (repo) @prb/drives does not use the database', () => {
    const manifest = JSON.parse(textOf('packages/drives/package.json')) as Record<string, unknown>;
    const dependencies = [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ].flatMap((group) => Object.keys((manifest[group] ?? {}) as Record<string, string>));
    expect(dependencies).toContain('@prb/rules');
    for (const name of ['@prb/db', '@prb/audit', 'pg', 'kysely']) {
      expect(dependencies).not.toContain(name);
    }

    const files = sourceFiles('packages/drives/src');
    expect(files.length).toBeGreaterThan(5);
    const all: string[] = [];
    for (const file of files) {
      const text = textOf(file);
      // The module names of the imports and exports: a comment may name @prb/db (limits.ts names
      // the pattern of it), and a parameter `node: JsonObject` is not a Node API.
      const modules = [...text.matchAll(MODULE_NAME)].map((match) => match[1] ?? match[2] ?? '');
      all.push(...modules);
      expect(
        modules.filter((name) => FORBIDDEN_MODULE.test(name)),
        file,
      ).toEqual([]);
      expect(text, file).not.toMatch(/\brequire\s*\(/);
    }
    // The scan finds the imports.
    expect(all).toContain('@prb/rules');
  });
});
