// R1-69 (lead decision L1): only the submit writes the payment state 'not_required', through
// paymentStateOf of @prb/application. No code chooses the payment state by a drive code.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

// Each file under a folder of the repository whose name matches, relative to the repository root.
function filesOf(dir: string, pattern: RegExp): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

function code(file: string): string {
  return codeLinesOf(text(file))
    .map((line) => line.text)
    .join('\n');
}

// The test-only packages (the worlds and the containers of the tests).
const TEST_PACKAGES = [
  'packages/test-world/src',
  'packages/testing/src',
  'packages/repo-tests/src',
];

const NOT_TEST = (file: string): boolean =>
  !/\.(test|spec)\.tsx?$/.test(file) && !file.includes('/test-support/');

// The non-test source files of apps/api/src and of each packages/*/src (not a test-only package).
function productSources(): string[] {
  const packages = readdirSync(join(repoRoot, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `packages/${entry.name}/src`)
    .filter((dir) => {
      if (TEST_PACKAGES.includes(dir)) return false;
      try {
        return readdirSync(join(repoRoot, dir)).length > 0;
      } catch {
        return false;
      }
    });
  return ['apps/api/src', ...packages].flatMap((dir) => filesOf(dir, /\.tsx?$/)).filter(NOT_TEST);
}

// The non-test source files of apps/portal/components.
function portalComponents(): string[] {
  return filesOf('apps/portal/components', /\.tsx?$/).filter(NOT_TEST);
}

const STORE = 'apps/api/src/application/application.store.ts';
const SERVICE = 'apps/api/src/application/application-submit.service.ts';

describe('the payment state of a zero-fee application', () => {
  it('TC-R1-69-06 only the submit writes not_required', () => {
    const products = productSources();
    // R1-17: the confirmation job and the sweep only read the state (a complete application).
    // R1-76: the model of the legacy PDF only reads the state (the fee lines `Rs. 0.00`).
    expect(products.filter((file) => code(file).includes('not_required'))).toEqual([
      'packages/application/src/payment.ts',
      'packages/documents/src/jobs/confirmation-job.ts',
      'packages/documents/src/jobs/rows.ts',
      'packages/documents/src/legacy/model.ts',
    ]);
    const migrations = filesOf('packages/db/migrations', /\.sql$/).filter((file) =>
      text(file).includes('not_required'),
    );
    // R1-17 (item gate R2): the trigger document_todo of 0015 only reads the state (a complete
    // application); it writes no payment state. R1-22 (drive 0018) replaces that function with
    // the same read of the state.
    expect(migrations.map((file) => file.slice('packages/db/migrations/'.length))).toEqual([
      'drive/0012_application_fee_payment.sql',
      'drive/0015_application_document.sql',
      'drive/0018_application_edit.sql',
    ]);
    expect(portalComponents().filter((file) => code(file).includes('not_required'))).toEqual([
      'apps/portal/components/apply/preview/SubmittedPanel.tsx',
    ]);
    expect(code(STORE)).toContain('payment_state: row.paymentState');
    expect(code(STORE)).not.toContain("'pending'");
    expect(code(SERVICE)).toContain('paymentStateOf(result.fee)');
    // No code chooses the payment state by a drive code.
    const payment = [...products, ...portalComponents()].filter((file) =>
      /payment_state|paymentState|not_required/.test(code(file)),
    );
    expect(payment.length).toBeGreaterThan(0);
    for (const file of payment) {
      expect(code(file), file).not.toMatch(/wbp_|kp_|t_nofee|t_mixfee/);
    }
  });
});
