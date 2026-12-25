// R1-22 (plan Task 10): the source guards of the edit of a submitted application. These tests are
// guards (TDD gaps of the plan): they pass before and after the code, and fail only when a later
// change breaks the rule.
// - TC-R1-22-35 (static): no fixed OTP and no Math.random in the files of the edit; the edit
//   service asks for and checks the code only through the OTP service of the account runtime.
// - TC-R1-22-42: no payment state literal in the files of the edit; the only write of the fee and
//   the payment state of an edit is updateEditedApplication with the result of feeAfterEdit.
// - TC-R1-22-88: no existing migration file changes (the SHA-256 of main, 5ecf0bd); the item adds
//   drive/0018_application_edit.sql; no test of the item is skipped or focused. The test job of CI
//   has no git history, so the values are written here (as summary-migrations.test.ts). The files
//   of drives/ are pinned by drives-unchanged.test.ts.
// - R1-22 L2: the log events of the edit service have fixed keys; no log call gets a value of the
//   body, the changes, the plan, a code or a token.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

function code(file: string): string {
  return codeLinesOf(text(file))
    .map((line) => line.text)
    .join('\n');
}

// Each file under a folder of the repository whose name matches, relative to the repository root.
function filesOf(dir: string, pattern: RegExp): string[] {
  if (!existsSync(join(repoRoot, dir))) return [];
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .filter((file) => !file.includes('/node_modules/'))
    .sort();
}

const SERVICE = 'apps/api/src/application/application-edit.service.ts';
// The uploads of the edit window (R1-85). A file row has the state 'pending': not a payment state.
const UPLOADS = 'apps/api/src/application/application-edit-files.service.ts';
const STORE = 'apps/api/src/application/application.store.ts';
const PAYMENT = 'packages/application/src/payment.ts';

/** The product files of the edit (plan Task 10). */
function editFiles(): string[] {
  return [
    'packages/application/src/edit.ts',
    SERVICE,
    UPLOADS,
    'apps/api/src/application/application-edit.dto.ts',
    'packages/documents/src/jobs/edit-notice-job.ts',
    ...filesOf('apps/portal/components/apply/edit', /\.tsx?$/),
  ];
}

const MIGRATION_HASHES: Record<string, string> = {
  'central/0001_platform.sql': '0036f7420c469ec785cc230a4f1e00dc60b307577c0feab3fea02b2fe115e57f',
  'central/0002_audit_log.sql': '9282187d52ff0cb9e61fb8d05cb95225d991ff99e6fca017e061788e9a0aec89',
  'central/0003_outbox_summary.sql':
    '98ed15282c194754b7a44f42fde10f01134ca07062c07f18efb44bed01c14b3a',
  'central/0004_notification_log.sql':
    '30754af9a97206d720adf8d9531b3e00bae7726a56a964e67b9d4fc8d9249306',
  'central/0005_audit_delete_guard.sql':
    '955bf1f78690f4c3b258fd49b28871fc6c8b488f52573f80c3862abbb2c8f227',
  'central/0006_audit_anchor.sql':
    '53b3d4595e2953761ca66b93efd20d7647d7fda3f3e06b82023ae1e7bd79b5f7',
  'central/0006_audit_redaction.sql':
    '4074c731d52ec554c61e6f70bdbb67a10601398eaefc3c674f2e979538261064',
  'central/0007_candidate_account.sql':
    '626c53c65ff6bb56dfd58475a6e40e90215d9b11fdaa1786c79856d4d778d983',
  'central/0008_candidate_profile.sql':
    '711028fb75afa2f3a0f6ba3849a6405b33e0763967ba25b0318ad64558d124d7',
  'central/0008_drive_config_version.sql':
    '5817e1bddc149898b7cfc1afab7f96916ef30905abe780ec86cd12abcef5cc24',
  'central/0009_staff_account.sql':
    'd82398f6f01e5b59192f577ded73aeec703a22f7c6b824be492f784ebee3f912',
  'central/0010_duplicate_check.sql':
    'ebf2579b20e85cec9f6445022a3d8f431b04e844f8f83ff8a25e95917d6b95d9',
  'central/0011_candidate_unlink.sql':
    '943e2ef82a6f07ac883ed3c8250069b3b39d6ba2219ae6d1f502f412d4224c57',
  'central/0012_drive_config_publish.sql':
    'cd84d83b5e6e79fe328f81fdb1fb6687217da4f161801dbc31dade08dfb6397b',
  'central/0013_audit_read_index.sql':
    'ba02e8a2a3645f06273bf42a018360fd74f29b9ef6eeb0c5795d090da9f2e9f8',
  'central/0017_summary_draft.sql':
    'b7a1e3dddb42b670269371aadeb0d667a4a830ba24a43932eb7a802055e79c9c',
  'central/0019_candidate_link_reason.sql':
    '929a40968461dd9c9317ddb7a71f2992b93ccfcc7892b3da1bb555c8baca8060',
  'central/0023_drive_config_withdraw.sql':
    '11977a0af82126e3b9ee837e5b61ee942d0ea7b54befddacbbadf4fe1e93c63e',
  'central/0024_profile_legacy_fields.sql':
    '5a4e12de82332c65643a742dee8fa8e50df3aa9355c1ebd8cfbdaeb8ff93f92d',
  'central/0025_hold_check_work.sql':
    'e6ac7082fec80fce55e18e5c87d05e658344706eb3eb9c360b380ce4b8c64b8a',
  'central/0026_summary_application_no_index.sql':
    'e7d1827fecbaa5b06a9cd688ced59d9d4ed265f83128c292838842a855248292',
  'drive/0001_standard_schema.sql':
    '2b844cea15854e20212fe8a2196fadb55909bb5b2fd8900e8a173417e5d72271',
  'drive/0002_audit_log.sql': '25d30ecde3d89e58dee994a11a0604f544c4b862bf608638e1f209ef8a1ea420',
  'drive/0003_outbox_summary.sql':
    '35da410a4a805158f9b2d8f9758ca8d8e8e29a2f35ea888c4b34c62620c536a1',
  'drive/0004_no_application_delete.sql':
    'c3cfb84d334b41e085fabdcab3909a923172b1b99d42109443d9cf7bbb989287',
  'drive/0005_audit_delete_guard.sql':
    '955bf1f78690f4c3b258fd49b28871fc6c8b488f52573f80c3862abbb2c8f227',
  'drive/0006_audit_redaction.sql':
    '4074c731d52ec554c61e6f70bdbb67a10601398eaefc3c674f2e979538261064',
  'drive/0007_application_draft.sql':
    'f95431914880b718d15563e2bb42be1ca5bf5176ce772f1b48b20a962cd3be31',
  'drive/0008_application_file.sql':
    'e839639431ffbc89b91dd82fbd03b70a2b859e6f11a472bc3e45d561a381cd60',
  'drive/0009_audit_read_index.sql':
    'ba02e8a2a3645f06273bf42a018360fd74f29b9ef6eeb0c5795d090da9f2e9f8',
  'drive/0010_draft_declarations.sql':
    '90323fde1defd932925b87c70e91f6d6ba93670f0ff9cc11248b1ddb584945e5',
  'drive/0011_application_submit.sql':
    '87be11e9ac1bac7f5ca0aede92d22b254597a9afbbdf1ba09d55d0941aeb6e5b',
  'drive/0012_application_fee_payment.sql':
    '3b7605b25b5ff6c1629e3f4ae2db134d3f739b9a9f5f351af95d9dfd22ad6637',
  'drive/0014_draft_summary_outbox.sql':
    '9ac4b45e2ca86f350dc00038ed5b7feb4525fb486ef25d7a1c573110135642e4',
  'drive/0015_application_document.sql':
    'b034eec9f7cb9aad0b185a79ec24ffa8442d7479cf26c20986a1aee69de27596',
  'drive/0016_application_hold.sql':
    '75210a30e29fc0d21de763c96a19cebbea09ec76600336dfb4438f22f274dcab',
};

const NEW_MIGRATION = 'drive/0018_application_edit.sql';

// The folders of the tests of the item.
const TEST_DIRS = [
  'apps/api/test',
  'apps/portal/test',
  'apps/portal/e2e',
  'apps/worker/test',
  ...readdirSync(join(repoRoot, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => [`packages/${entry.name}/test`, `packages/${entry.name}/src`]),
];

describe('the source guards of the edit (R1-22)', () => {
  it('TC-R1-22-35 (static) no fixed OTP and no Math.random; the code comes from the OTP service', () => {
    const files = editFiles();
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const file of files) {
      const source = code(file);
      expect(source, file).not.toContain('Math.random');
      expect(source, file).not.toContain('000000');
      expect(source, file).not.toContain('666666');
    }
    const service = code(SERVICE);
    for (const call of ['requestOtp', 'verifyOtp', 'checkVerification', 'consumeVerification']) {
      const all = service.match(new RegExp(`\\.${call}\\(`, 'g')) ?? [];
      const runtime = service.match(new RegExp(`this\\.runtime\\.otp\\.${call}\\(`, 'g')) ?? [];
      expect(all.length, call).toBe(1);
      expect(runtime.length, call).toBe(1);
    }
    expect(service).toContain("const PURPOSE = 'application_edit';");
    // Owner answer Q5 (b) of 2026-12-18: an SMS OTP and an e-mail OTP.
    expect(service).toContain("const CHANNELS = ['sms', 'email'] as const;");
  });

  it('TC-R1-22-42 no new payment state; the fee of an edit comes only from feeAfterEdit', () => {
    for (const file of [...editFiles(), STORE].filter((name) => name !== UPLOADS)) {
      expect(code(file), file).not.toMatch(/['"`](pending|not_required|paid)['"`]/);
    }
    expect(code(UPLOADS)).not.toMatch(/payment|['"`](not_required|paid)['"`]|\bfee\b/i);
    expect(code(PAYMENT)).toContain(
      "export const PAYMENT_STATES = ['pending', 'not_required', 'paid'] as const;",
    );
    // The only caller of updateEditedApplication is the edit service.
    const sources = [
      'apps/api/src',
      'apps/worker/src',
      ...readdirSync(join(repoRoot, 'packages'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== 'repo-tests')
        .map((entry) => `packages/${entry.name}/src`),
    ];
    const callers = sources
      .flatMap((dir) => filesOf(dir, /\.tsx?$/))
      .filter((file) => code(file).includes('updateEditedApplication('));
    expect(callers).toEqual([SERVICE, STORE].sort());
    const service = code(SERVICE);
    expect(service.match(/updateEditedApplication\(/g)).toHaveLength(1);
    expect(service.match(/feeAfterEdit\(/g)).toHaveLength(1);
    // The fee and the payment state of the update are the result of feeAfterEdit, or the values
    // of the row when it gives 'same'.
    expect(service).toContain(
      'const fee = feeAfterEdit({ fee: row.fee, paymentState: row.paymentState }, columns.fee);',
    );
    expect(service).toMatch(
      /fee\.kind === 'change'\s*\? \{ fee: fee\.fee, paymentState: fee\.paymentState \}\s*: \{ fee: row\.fee, paymentState: row\.paymentState \}/,
    );
    expect(service).toMatch(/updateEditedApplication\(trx, \{[^}]*\.\.\.paid,\s*\}\)/);
  });

  it('TC-R1-22-88 no existing migration changes; the item adds drive 0018; no test is skipped', () => {
    const root = join(repoRoot, 'packages/db/migrations');
    for (const [file, hash] of Object.entries(MIGRATION_HASHES)) {
      expect(existsSync(join(root, file)), file).toBe(true);
      const actual = createHash('sha256')
        .update(readFileSync(join(root, file)))
        .digest('hex');
      expect(actual, file).toBe(hash);
    }
    expect(existsSync(join(root, NEW_MIGRATION))).toBe(true);
    // The tests of the item: no skip, no only, no todo.
    const tests = TEST_DIRS.flatMap((dir) => filesOf(dir, /\.(test|spec)\.tsx?$/)).filter((file) =>
      /TC-R1-22-|R1-22 P[0-9]/.test(text(file)),
    );
    expect(tests.length).toBeGreaterThanOrEqual(20);
    for (const file of tests) {
      expect(code(file), file).not.toMatch(/\b(it|test|describe)\.(skip|only|todo)\b|\.only\(/);
    }
  });

  it('R1-22 L2 the log events of the edit service hold no value, code or token', () => {
    const service = code(SERVICE);
    const events = [...service.matchAll(/event: '([a-z_]+)'/g)].map((match) => match[1]);
    // application_held: the hold rule of R1-68 after an edit, as the submit logs it.
    expect(events.sort()).toEqual([
      'application_edit_refused',
      'application_edited',
      'application_held',
    ]);
    const calls = service.split('this.logger.').slice(1);
    expect(calls).toHaveLength(events.length);
    for (const call of calls) {
      const args = call.slice(0, call.indexOf(');'));
      for (const word of [
        'body',
        'changes',
        'values',
        'plan',
        'token',
        'code:',
        'parsed',
        'mobile',
      ]) {
        const keys = args.replace(/code: error\.code/, '');
        expect(keys, word).not.toContain(word);
      }
    }
  });
});
