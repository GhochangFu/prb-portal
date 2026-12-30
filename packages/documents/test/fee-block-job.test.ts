// R1-151 point 5: the job application-pdf makes the new template versions, and the PDFs that exist
// stay, on a real PostgreSQL and SeaweedFS with the fake renderer. Invented candidates only.
import { describe, expect, it } from 'vitest';
import { runApplicationPdf, type PdfJobDeps } from '../src/jobs/pdf-job.js';
import type { DocumentJobData } from '../src/jobs/queue.js';
import { runDocumentsSweep } from '../src/jobs/sweep-job.js';
import { LIBRARY } from '../src/library/index.js';
import { E1, efrSeedOptions } from '../src/test-support/efr-seed.js';
import { createFakeRenderer } from '../src/test-support/fake-renderer.js';
import { F1, K1, legacySeedOptions } from '../src/test-support/legacy-seed.js';
import type { SeedOptions } from '../src/test-support/seed.js';
import {
  DATABASE,
  DRIVE,
  sha256,
  useDocumentsWorld,
  type DocumentsWorld,
} from './support/world.js';

const world = useDocumentsWorld();

const LABELS = ['Application Fees', 'Bank Charge', 'Processing Charge', 'Total Fees paid'];

/** The 2 layouts: the seed, the version of main and the version of R1-151. */
const LAYOUTS: readonly [string, () => SeedOptions, number, number][] = [
  ['no pdf block', () => legacySeedOptions(F1), 4, 8],
  ['pdf block', () => efrSeedOptions(E1), 7, 9],
];

function setup(w: DocumentsWorld, extra: Partial<PdfJobDeps> = {}) {
  const renderer = createFakeRenderer();
  const deps: PdfJobDeps = {
    centralDatabaseUrl: w.audit.appUrl,
    store: w.store,
    renderer,
    logger: w.logger,
    checksumKey: K1,
    ...extra,
  };
  return { deps, renderer };
}

const run = { jobId: 'pdf-drive_a-r1-151', lastAttempt: false };

/** An edit, by SQL as the owner (the pattern of edited-on-pdf.test.ts). */
async function editByOwner(w: DocumentsWorld, applicationId: string): Promise<void> {
  await w.sql(DATABASE, (client) =>
    client.query('update application set edit_count = 1 where id = $1::bigint', [applicationId]),
  );
  await w.sql(DATABASE, (client) =>
    client.query(
      "insert into application_edit (application_id, edit_no, from_version, to_version, config_version, old_values, new_values, edited_by, edited_at) select id, 1, 1, 2, config_version, '{}'::jsonb, '{}'::jsonb, candidate_id, $2::timestamptz from application where id = $1::bigint",
      [applicationId, '2026-04-02T05:00:00.000Z'],
    ),
  );
}

describe('R1-151 the PDF job and the fee lines', () => {
  for (const [name, seed, before, now] of LAYOUTS) {
    it(`TC-R1-151-43 a not_required application gets 1 PDF of the new version with no fee line (${name})`, async () => {
      const w = world();
      const { applicationId } = await w.seed(seed());
      const data: DocumentJobData = { driveCode: DRIVE, applicationId };
      const { deps, renderer } = setup(w);
      const objects = await w.documentObjectCount();
      const both = await Promise.all([
        runApplicationPdf(deps, data, run),
        runApplicationPdf(deps, data, run),
      ]);
      expect(both.map((result) => result.status).sort()).toEqual(['exists', 'made']);
      await expect(runApplicationPdf(deps, data, run)).resolves.toEqual({ status: 'exists' });
      const rows = await w.documents(applicationId);
      expect(rows.map((row) => [row.template_code, row.template_version])).toEqual([
        ['application_pdf_legacy', now],
      ]);
      expect(await w.documentObjectCount()).toBe(objects + 1);

      await editByOwner(w, applicationId);
      await expect(runApplicationPdf(deps, { ...data, editNo: 1 }, run)).resolves.toEqual({
        status: 'made',
      });
      expect((await w.documents(applicationId)).map((row) => row.template_version)).toEqual([
        now,
        now,
      ]);
      expect(renderer.calls.at(-1)).toContain('Edited on 02 Apr 2026 10:30:00');
      expect(renderer.calls.length).toBeGreaterThanOrEqual(2);
      for (const html of renderer.calls) {
        for (const label of LABELS) expect(html).not.toContain(label);
      }
    });

    it(`TC-R1-151-44 a PDF of the version before stays, and the sweep adds no job for it (${name})`, async () => {
      const w = world();
      const { applicationId } = await w.seed(seed());
      const data: DocumentJobData = { driveCode: DRIVE, applicationId };
      // The library of main: it has no version 8 and no version 9.
      const old = setup(w, { library: LIBRARY.filter((template) => template.version < 8) });
      await expect(runApplicationPdf(old.deps, data, run)).resolves.toEqual({ status: 'made' });
      const rows = await w.documents(applicationId);
      expect(rows.map((row) => row.template_version)).toEqual([before]);
      expect(old.renderer.calls[0]).toContain('Application Fees : <b>Rs. 0.00</b>');
      const key = rows[0]?.object_key ?? '';
      const file = await w.objectAt(key);
      if (file === undefined) throw new Error('no object');

      const queued: DocumentJobData[] = [];
      const add = (item: DocumentJobData) => {
        queued.push(item);
        return Promise.resolve(true);
      };
      const none = () => Promise.resolve(true);
      await runDocumentsSweep(
        { centralDatabaseUrl: w.audit.appUrl, logger: w.logger, confirmations: false },
        { pdf: add, confirmation: none, editNotice: none },
      );
      expect(queued).toEqual([]);
      expect(await w.documents(applicationId)).toEqual(rows);
      const after = await w.objectAt(key);
      expect(after === undefined ? undefined : sha256(after)).toBe(sha256(file));
      expect(rows[0]?.sha256).toBe(sha256(file));
    });
  }
});
