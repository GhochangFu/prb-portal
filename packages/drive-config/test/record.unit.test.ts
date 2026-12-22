// Tests of `drive-config record` without a database and without MIGRATION_DATABASE_URL: the
// loader (step 1) and the test candidates (step 2) run before the settings are read (step 3 of
// "record steps" of the plan), so their lines come first and alone.
import { afterAll, describe, expect, it } from 'vitest';
import { readDriveFiles } from '../src/files.js';
import { recordDriveConfig } from '../src/record.js';
import { ACTOR, REASON, removeTrees, record, setFullFee, tree } from './support/record.js';
import { configPath, longPdf, sample } from './support/trees.js';

afterAll(async () => {
  await removeTrees();
});

/** No line names the setting: the settings were not read. */
function expectNoSettingsError(lines: readonly string[]): void {
  for (const line of lines) {
    expect(line).not.toContain('MIGRATION_DATABASE_URL');
  }
}

describe('drive-config record (no settings)', () => {
  it('TC-R1-10-43 (no settings) a configuration that fails the loader gives only the loader lines', async () => {
    const root = await tree([
      {
        code: 'test_bad_drive',
        edit: (config) => {
          config.closesAt = '2024-02-01T00:00:00+05:30';
        },
      },
    ]);
    const run = await record(null, root, 'test_bad_drive');
    expect(run.code).toBe(1);
    expect(run.out).toEqual([]);
    expect(run.err).toEqual(['closesAt: closes_before_opens']);
    expectNoSettingsError(run.err);
  });

  it('TC-R1-10-44 (no settings) test candidates that fail or are missing give only their lines', async () => {
    const root = await tree([
      {
        code: 'test_drive_b',
        edit: (config) => {
          setFullFee(config, 25000);
        },
        candidates: [sample('c32-fee')],
      },
      { code: 'test_drive_d', candidates: null },
    ]);

    const failed = await record(null, root, 'test_drive_b');
    expect(failed.code).toBe(1);
    expect(failed.out).toEqual([]);
    expect(failed.err[0]).toBe('test_candidates_failed (failed: 1, gaps: 0)');
    expect(
      failed.err.some(
        (line) =>
          line.includes('c32-fee') &&
          line.includes('fee.online') &&
          line.includes('17000') &&
          line.includes('27000'),
      ),
    ).toBe(true);
    expectNoSettingsError(failed.err);

    const missing = await record(null, root, 'test_drive_d');
    expect(missing.code).toBe(1);
    expect(missing.out).toEqual([]);
    expect(missing.err).toEqual(['test_candidates_missing']);
    expectNoSettingsError(missing.err);
  });

  it('TC-R1-10-43 (no settings) recordDriveConfig refuses a loader fault before any connection', async () => {
    const root = await tree([
      {
        code: 'test_bad_drive',
        edit: (config) => {
          config.closesAt = '2024-02-01T00:00:00+05:30';
        },
      },
    ]);
    const read = await readDriveFiles(configPath(root, 'test_bad_drive'), root);
    if (!read.ok) {
      throw new Error('the test files are not read');
    }
    // Port 1 of the local host: a connection would fail with database_unavailable.
    const result = await recordDriveConfig({
      files: read.files,
      actor: ACTOR,
      reason: REASON,
      url: 'postgres://nobody@127.0.0.1:1/prb_central',
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid_config', created: false });
  });

  it('TC-R1-90-15 (upload) a pdf block that cannot fit page 2 is refused before the settings', async () => {
    // Owner answer Q4 (b) of #122: the check runs at upload (record) and at publish.
    const root = await tree([
      {
        code: 'test_layout_upload',
        edit: (config) => {
          longPdf(config);
        },
      },
    ]);
    const run = await record(null, root, 'test_layout_upload');
    expect(run.code).toBe(1);
    expect(run.out).toEqual([]);
    expect(run.err).toEqual(['pdf: legacy_layout_overflow']);
    expectNoSettingsError(run.err);
    const fits = await tree([
      {
        code: 'test_layout_fits',
        edit: (config) => {
          longPdf(config, 1);
        },
      },
    ]);
    const ok = await record(null, fits, 'test_layout_fits');
    expect(ok.err.join('\n')).not.toContain('legacy_layout_overflow');
  });
});
