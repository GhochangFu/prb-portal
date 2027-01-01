// The check of a configuration draft through the API (R1-108, design §8.3, §8.4): the loader and
// the runner of the record, with the area codes of the database, for 1 revision of the draft.
import { CODE, type JsonObject } from '@prb/drive-config/test-support';
import { describe, expect, it } from 'vitest';
import {
  checked,
  d1,
  dates,
  draftRows,
  editor,
  found,
  names,
  putSource,
  started,
  useDraftWorld,
} from './drive-draft-world.js';

const world = useDraftWorld();
const CENTRAL = 'prb_central';
const OPENS = '2027-03-01T00:00:01+05:30';
const CLOSES = '2027-03-31T23:59:59+05:30';

// The age date of the file is also the reference date of the age rules.
function setAgeDate(config: JsonObject, date: string): void {
  config.ageReferenceDate = date;
  (config.rules as { age: JsonObject }).age.referenceDate = date;
}

// 14 long lines of the legacy PDF: the longest values cannot fit page 2.
function longPdf(config: JsonObject): void {
  config.templates = { applicationPdf: 'application_pdf_legacy' };
  config.formTitle = { en: 'TEST APPLICATION FORM' };
  const { fields } = (config.rules as { form: { fields: JsonObject[] } }).form;
  const ids = Array.from({ length: 14 }, (_, index) => `long_${String(index + 1)}`);
  for (const id of ids) {
    fields.push({
      id,
      section: 'service',
      type: 'text',
      label: { en: id, bn: 'দীর্ঘ' },
      required: false,
      maxLength: 200,
    });
  }
  config.pdf = {
    examinations: ['madhyamik'],
    lines: ids.map((field) => ({ field, label: { en: 'Long', bn: 'দীর্ঘ' } })),
  };
}

describe('the check of a draft', () => {
  it('TC-R1-108-40 a new draft passes', async () => {
    const w = world();
    const draft = await d1(w);
    const check = await checked(w, draft.id);
    expect(check).toStrictEqual({
      id: draft.id,
      revision: 1,
      status: 'passed',
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      errors: [],
      candidates: { total: 195, passed: 195, failed: 0, gaps: 0 },
      // The source has the same first letters and the same year.
      warnings: [{ code: 'same_application_prefix', drive: CODE, prefix: 'KC' }],
    });
  });

  it('TC-R1-108-41 a new date and a new fee change the results', async () => {
    const w = world();
    const first = editor(w, await d1(w));
    await first.save(dates(first.body, { ageReferenceDate: '2027-01-01' }));
    const second = editor(w, await started(w, { driveCode: 'kp_cons_2028' }));
    const { esahaj, feeRows } = second.body.basic;
    await second.save({
      part: 'fees',
      fees: {
        esahaj: { enabled: esahaj.enabled, chargePaise: esahaj.chargePaise ?? 0 },
        rows: feeRows.map((row) => ({
          id: row.id,
          applicationFee: row.id === 'fee_full' ? 16000 : (row.applicationFee ?? 0),
          processingCharge: row.processingCharge ?? 0,
        })),
      },
    });
    for (const [draft, failed] of [
      [first, 146],
      [second, 150],
    ] as const) {
      expect(await draft.check()).toMatchObject({
        status: 'failed',
        revision: 2,
        errors: [],
        candidates: { total: 195, passed: 195 - failed, failed, gaps: 0 },
      });
    }
  });

  it('TC-R1-108-42 a PDF text that is too long for the layout', async () => {
    const w = world();
    await putSource(w, { code: 'kp_long_2024', edit: longPdf });
    const draft = await started(w, { sourceDrive: 'kp_long_2024' });
    const check = await checked(w, draft.id);
    expect(check).toMatchObject({ status: 'invalid_config', contentHash: null });
    expect(found(check)).toStrictEqual(['pdf: legacy_layout_overflow']);
  });

  it('TC-R1-108-43 the area codes come from the master tables', async () => {
    const w = world();
    await putSource(w, {
      code: 'kp_area_2024',
      edit: (config) => {
        const rules = config.rules as JsonObject;
        const form = rules.form as { sections: { id: string }[]; fields: JsonObject[] };
        form.fields.push({
          id: 'hill_area',
          section: form.sections[0]?.id,
          type: 'yes_no',
          required: false,
          label: { en: 'Hill area', bn: 'পার্বত্য এলাকা' },
        });
        rules.profileAreas = [{ field: 'hill_area', districts: ['999'], subdivisions: [] }];
      },
    });
    const draft = await started(w, { sourceDrive: 'kp_area_2024' });
    expect(found(await checked(w, draft.id))).toStrictEqual([
      'rules.profileAreas[0].districts[0]: unknown_code',
    ]);
    await w.asMigrator((c) =>
      c.query(
        "insert into public.district (code, name_en, name_bn, active) values ('999', 'Test', 'টেস্ট', true)",
      ),
    );
    try {
      // No error. 2 stored candidates name their visible fields, and the new field is one more.
      expect(await checked(w, draft.id)).toMatchObject({
        status: 'failed',
        errors: [],
        candidates: { total: 195, passed: 193, failed: 2, gaps: 0 },
      });
    } finally {
      await w.pg.guardOff(CENTRAL, (c) =>
        c.query("delete from public.district where code = '999'"),
      );
    }
  });

  it('TC-R1-108-44 a result belongs to 1 revision', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    expect(await draft.check()).toMatchObject({ revision: 1, status: 'passed' });
    await draft.save(names('KP', ''), 'SA2');
    const rows = await draftRows(w);
    const check = await draft.check();
    expect(check).toMatchObject({ revision: 2, status: 'invalid_config' });
    expect(found(check)).toStrictEqual(['names.bn: missing_label']);
    expect(await draftRows(w)).toStrictEqual(rows);
  });

  it('TC-R1-108-46 another drive with the same start of the application number', async () => {
    const w = world();
    await putSource(w, {
      code: 'wbp_cons_2027',
      edit: (config) => {
        setAgeDate(config, '2027-01-01');
      },
    });
    const draft = editor(w, await started(w, { driveCode: 'wbp_clerk_2027' }));
    expect((await draft.check()).warnings).toStrictEqual([
      { code: 'same_application_prefix', drive: 'wbp_cons_2024', prefix: 'WC' },
    ]);
    // The year comes from the age date, not from the opening time (R1-164).
    await draft.save(dates(draft.body, { opensAt: OPENS, closesAt: CLOSES }));
    expect((await draft.check()).warnings).toStrictEqual([
      { code: 'same_application_prefix', drive: 'wbp_cons_2024', prefix: 'WC' },
    ]);
    await draft.save(dates(draft.body, { ageReferenceDate: '2027-01-01' }));
    const check = await draft.check();
    expect(check.warnings).toStrictEqual([
      { code: 'same_application_prefix', drive: 'wbp_cons_2027', prefix: 'WC' },
    ]);
    expect(JSON.stringify(check.errors)).not.toContain('prefix');
    // An age date with no year has no warning.
    await draft.save(dates(draft.body, { ageReferenceDate: '' }));
    expect((await draft.check()).warnings).toStrictEqual([]);
  });
});
