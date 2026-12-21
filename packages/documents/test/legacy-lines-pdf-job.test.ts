// The job application-pdf with the lines of the drive file (R1-88) on a real PostgreSQL and
// SeaweedFS, with the fake renderer (no browser in the group `apps` of CI). The helpers are copies
// of legacy-pdf-job.test.ts (R1-76).
import { createHash } from 'node:crypto';
import type { FileStore } from '@prb/files';
import { describe, expect, it } from 'vitest';
import { runApplicationPdf, type PdfJobDeps } from '../src/jobs/pdf-job.js';
import { createFakeRenderer, type FakeRenderer } from '../src/test-support/fake-renderer.js';
import {
  F1,
  K1,
  legacySeedOptions,
  type LegacyCandidate,
} from '../src/test-support/legacy-seed.js';
import { DRIVE, useDocumentsWorld, type DocumentsWorld } from './support/world.js';

const world = useDocumentsWorld();

// The golden values of main (plan Task 1, recorded before the first code change of R1-88).
/** LD_F1: the source digest of F1 on DRV_L with application_pdf_legacy version 2. */
const LD_F1 = '778400c891c079f6731d49fd72472bda5cf138b586b9b34e3f3ee8355f413191';
/** LS_F1_V2: the SHA-256 (hex) of the HTML of F1 with application_pdf_legacy version 2. */
const LS_F1_V2 = 'ea199d7b20ada5163a8d874060b669e8428c028d34ec5e81dff48c344ce10ba8';

interface StoreSpy extends FileStore {
  puts: string[];
}

/** A store that wraps the real one and records the keys of the put calls. */
function spyStore(inner: FileStore): StoreSpy {
  const spy: StoreSpy = {
    puts: [],
    presignPut: (input) => inner.presignPut(input),
    presignGet: (key, options) => inner.presignGet(key, options),
    sizeOf: (key) => inner.sizeOf(key),
    read: (key, maxBytes) => inner.read(key, maxBytes),
    async put(key, body, contentType) {
      spy.puts.push(key);
      return inner.put(key, body, contentType);
    },
    close: () => undefined,
  };
  return spy;
}

interface Run {
  deps: PdfJobDeps;
  renderer: FakeRenderer;
  store: StoreSpy;
}

function setup(w: DocumentsWorld, extra: Partial<PdfJobDeps> = {}): Run {
  const renderer = createFakeRenderer();
  const store = spyStore(w.store);
  return {
    renderer,
    store,
    deps: {
      centralDatabaseUrl: w.audit.appUrl,
      store,
      renderer,
      logger: w.logger,
      ...extra,
    },
  };
}

function job(applicationId: string, driveCode = DRIVE) {
  return { driveCode, applicationId };
}

function run(jobId = 'pdf-drive_a-test', lastAttempt = false) {
  return { jobId, lastAttempt };
}

/**
 * Seeds the legacy candidate on the test drive file. `account` gives the account its own mobile
 * and e-mail (the account table has unique values); the snapshot keeps the values of the profile.
 */
function seedLegacy(
  w: DocumentsWorld,
  candidate: LegacyCandidate,
  account?: { mobile: string; email: string },
) {
  const options = legacySeedOptions(candidate);
  return w.seed({ ...options, candidate: { ...options.candidate, ...account } });
}

describe('runApplicationPdf with the lines of the drive file', () => {
  it('TC-R1-88-34 a drive with no pdf block keeps version 2 and the digest of main; the PDF is not made again', async () => {
    const w = world();
    const { applicationId } = await seedLegacy(w, F1);
    const objects = await w.documentObjectCount();
    const { deps, renderer, store } = setup(w, { checksumKey: K1 });
    await expect(
      runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-34')),
    ).resolves.toEqual({ status: 'made' });
    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      template_code: 'application_pdf_legacy',
      template_version: 2,
      source_digest: LD_F1,
    });
    expect(renderer.calls).toHaveLength(1);
    expect(
      createHash('sha256')
        .update(renderer.calls[0] ?? '', 'utf8')
        .digest('hex'),
    ).toBe(LS_F1_V2);
    for (let index = 0; index < 2; index += 1) {
      await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
        status: 'exists',
      });
    }
    expect(await w.documents(applicationId)).toHaveLength(1);
    expect(await w.documentObjectCount()).toBe(objects + 1);
    expect(await w.events('application.pdf_made')).toHaveLength(1);
    expect(store.puts).toHaveLength(1);
  });
});
