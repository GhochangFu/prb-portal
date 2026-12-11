// The checks of the configuration on each save of a section (R1-14, guard task): required fields,
// profile values, field types and limits, pick lists, yes/no, dates and cross-field rules. Each
// 422 has the items { path, fieldId, code, params } in order and writes nothing. No test checks a
// message text (L10): the portal makes the texts from the codes.
import { describe, expect, it } from 'vitest';
import {
  EDU_W,
  P1,
  P4,
  P6,
  SVC_H,
  SVC_N,
  T1,
  bodyOf,
  draftRow,
  expectInvalid,
  expectNothingWritten,
  saverOf,
  setClock,
  statesOf,
  useDraftWorld,
  withDraft,
} from './draft-world.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';

function valuesOf(res: { body: unknown }): Record<string, unknown> {
  return (res.body as { values: Record<string, unknown> }).values;
}

describe('the checks of the configuration on a save', () => {
  it('TC-R1-14-18 a field shown by a profile value is required only when it is shown', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p6 = await withDraft(w, c, P6);

    // (a)
    const a = await saverOf(c, p1.cookie, DBW).save('personal', {});
    expect(a.status, a.text).toBe(200);
    expect(bodyOf(a).version).toBe(2);
    expect(statesOf(a)[0]).toBe('complete');

    // (b)
    const p6Draft = saverOf(c, p6.cookie, DBW);
    await expectNothingWritten(w, async () => {
      expectInvalid(await p6Draft.save('personal', {}), [
        { fieldId: 'tg_declaration', code: 'required' },
      ]);
    });
    // (c)
    const cRes = await p6Draft.save('personal', { tg_declaration: true });
    expect(cRes.status, cRes.text).toBe(200);
    expect(valuesOf(cRes).tg_declaration).toBe(true);

    // (d) A new draft of P1: the field is not shown for gender M.
    const fresh = await withDraft(w, c, P1);
    const d = await saverOf(c, fresh.cookie, DBW).save('personal', { tg_declaration: true });
    expect(d.status, d.text).toBe(200);
    expect(valuesOf(d)).not.toHaveProperty('tg_declaration');
    expect((await draftRow(w, DBW, fresh.id))?.field_values).not.toHaveProperty('tg_declaration');
  });

  it('TC-R1-14-19 a profile value in a body gives from_profile', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const draft = saverOf(c, p1.cookie, DBW);
    const bodies: [string, unknown][] = [
      ['category', 'C'],
      ['birth_date', '2000-01-01'],
      ['gender', 'F'],
      ['domicile_state', '10'],
      ['ews', true],
      ['category', 'G'],
    ];
    await expectNothingWritten(w, async () => {
      for (const [key, value] of bodies) {
        expectInvalid(await draft.save('personal', { [key]: value }), [
          { fieldId: key, code: 'from_profile' },
        ]);
      }
    });
  });

  it('TC-R1-14-20 the required fields of a section, in the order of the form', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const draft = saverOf(c, p1.cookie, DBW);
    await expectNothingWritten(w, async () => {
      expectInvalid(
        await draft.save('service', { service_group: 'H' }),
        ['service_years', 'service_months', 'service_days', 'nco', 'msp'].map((fieldId) => ({
          fieldId,
          code: 'required',
        })),
      );
      expectInvalid(
        await draft.save('service', {}),
        ['service_group', 'nco', 'msp'].map((fieldId) => ({ fieldId, code: 'required' })),
      );
      expectInvalid(await draft.save('service', { service_group: 'N', nco: null, msp: false }), [
        { fieldId: 'nco', code: 'required' },
      ]);
    });
  });

  it('TC-R1-14-21 the limits of the number fields', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const draft = saverOf(c, p1.cookie, DBW);

    for (const values of [SVC_H(0, 0, 0), SVC_H(40, 11, 29)]) {
      const res = await draft.save('service', values);
      expect(res.status, res.text).toBe(200);
    }
    const cases: [Record<string, unknown>, string, string, Record<string, unknown>][] = [
      [SVC_H(-1, 0, 0), 'service_years', 'below_min', { min: 0 }],
      [SVC_H(41, 0, 0), 'service_years', 'above_max', { max: 40 }],
      [SVC_H(3.5, 0, 0), 'service_years', 'too_many_decimals', { decimals: 0 }],
      [SVC_H('3', 0, 0), 'service_years', 'wrong_type', {}],
      [SVC_H(3, 12, 0), 'service_months', 'above_max', { max: 11 }],
      [SVC_H(3, 0, 30), 'service_days', 'above_max', { max: 29 }],
      [SVC_H(null, 0, 0), 'service_years', 'required', {}],
      [SVC_H(3, -1, 0), 'service_months', 'below_min', { min: 0 }],
    ];
    await expectNothingWritten(w, async () => {
      for (const [values, fieldId, code, params] of cases) {
        expectInvalid(await draft.save('service', values), [{ fieldId, code, params }]);
      }
    });
  });

  it('TC-R1-14-22 the limits of the years of education', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const draft = saverOf(c, p1.cookie, DBW);
    const noGraduation = { class_x_year: 2011, hs_passed: true, hs_year: 2013 };
    const noHs = { class_x_year: 2011, hs_passed: true, graduation_year: 2016 };

    for (const values of [
      EDU_W,
      { ...EDU_W, class_x_year: 1970 },
      { ...EDU_W, class_x_year: 2023 },
      { ...EDU_W, hs_year: 2024 },
      noGraduation,
      { ...EDU_W, class_x_year: 2023, hs_year: 2013 },
    ]) {
      const res = await draft.save('education', values);
      expect(res.status, `${JSON.stringify(values)} ${res.text}`).toBe(200);
    }
    await expectNothingWritten(w, async () => {
      expectInvalid(await draft.save('education', { ...EDU_W, class_x_year: 1969 }), [
        { fieldId: 'class_x_year', code: 'below_min', params: { min: 1970 } },
      ]);
      expectInvalid(await draft.save('education', { ...EDU_W, class_x_year: 2024 }), [
        { fieldId: 'class_x_year', code: 'above_max', params: { max: 2023 } },
      ]);
      expectInvalid(await draft.save('education', { ...EDU_W, hs_year: 2025 }), [
        { fieldId: 'hs_year', code: 'above_max', params: { max: 2024 } },
      ]);
      expectInvalid(await draft.save('education', noHs), [
        { fieldId: 'hs_year', code: 'required' },
      ]);
    });
  });

  it('TC-R1-14-23 a value that is not an option of the drive gives not_in_list', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    expect((await saverOf(c, p1.cookie, 'kp_cons_2024').start()).status).toBe(201);
    expect((await saverOf(c, p1.cookie, 'wbp_si_2024').start()).status).toBe(201);
    const wbp = saverOf(c, p1.cookie, DBW);
    const kp = saverOf(c, p1.cookie, 'kp_cons_2024');
    const si = saverOf(c, p1.cookie, 'wbp_si_2024');

    await expectNothingWritten(w, async () => {
      // (a)
      for (const group of ['X', 'n', '', 'None']) {
        expectInvalid(await wbp.save('service', { ...SVC_N, service_group: group }), [
          { fieldId: 'service_group', code: 'not_in_list' },
        ]);
      }
      expectInvalid(await wbp.save('service', { ...SVC_N, service_group: 1 }), [
        { fieldId: 'service_group', code: 'wrong_type' },
      ]);
      // (b) V is an option of wbp_cons_2024.
      expectInvalid(
        await wbp.save('service', { ...SVC_N, service_group: 'V' }),
        ['service_years', 'service_months', 'service_days'].map((fieldId) => ({
          fieldId,
          code: 'required',
        })),
      );
      // (c) kp_cons_2024 has no V.
      expectInvalid(await kp.save('service', { ...SVC_N, service_group: 'V' }), [
        { fieldId: 'service_group', code: 'not_in_list' },
      ]);
      // (d)
      for (const option of ['SGT', 'ALL3']) {
        expectInvalid(await si.save('post', { post_option: option, paper_language: 'BN' }), [
          { fieldId: 'post_option', code: 'not_in_list' },
        ]);
      }
      // (e) Codes are case-sensitive.
      expectInvalid(await si.save('post', { post_option: 'UB', paper_language: 'bn' }), [
        { fieldId: 'paper_language', code: 'not_in_list' },
      ]);
    });
    const both = await si.save('post', { post_option: 'BOTH', paper_language: 'BN' });
    expect(both.status, both.text).toBe(200);
  });

  it('TC-R1-14-24 a yes/no field takes only true or false', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const draft = saverOf(c, p1.cookie, DBW);
    await expectNothingWritten(w, async () => {
      for (const value of ['true', 1, 'yes']) {
        expectInvalid(await draft.save('service', { service_group: 'N', msp: false, nco: value }), [
          { fieldId: 'nco', code: 'wrong_type' },
        ]);
      }
    });
    const res = await draft.save('service', { service_group: 'N', msp: false, nco: true });
    expect(res.status, res.text).toBe(200);
    expect(valuesOf(res).nco).toBe(true);
  });

  it('TC-R1-14-25 the dates of a cross-field rule', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const draft = saverOf(c, p1.cookie, DBW);
    const msp = (from: string | undefined, to: string): Record<string, unknown> => ({
      service_group: 'N',
      nco: false,
      msp: true,
      ...(from === undefined ? {} : { msp_from: from }),
      msp_to: to,
    });

    for (const values of [msp('2021-06-01', '2023-06-01'), msp('2021-06-01', '2021-06-02')]) {
      const res = await draft.save('service', values);
      expect(res.status, res.text).toBe(200);
    }
    await expectNothingWritten(w, async () => {
      expectInvalid(await draft.save('service', msp('2021-02-30', '2023-06-01')), [
        { fieldId: 'msp_from', code: 'invalid_date' },
      ]);
      for (const from of ['2021-1-5', '01-06-2021']) {
        expectInvalid(await draft.save('service', msp(from, '2023-06-01')), [
          { fieldId: 'msp_from', code: 'wrong_type' },
        ]);
      }
      expectInvalid(await draft.save('service', msp('2021-06-01', '2021-06-01')), [
        {
          path: 'values.msp_to',
          fieldId: 'msp_to',
          code: 'cross_field',
          params: { ruleId: 'msp_order' },
        },
      ]);
      expectInvalid(await draft.save('service', msp(undefined, '2023-06-01')), [
        { fieldId: 'msp_from', code: 'required' },
      ]);
    });
  });

  it('TC-R1-14-26 the cross-field rules with an offset of wbp_si_2024', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p4 = await withDraft(w, c, P4, 'wbp_si_2024');
    const draft = saverOf(c, p4.cookie, 'wbp_si_2024');
    const edu = (x: number, h: number, g?: number): Record<string, unknown> => ({
      class_x_year: x,
      hs_year: h,
      ...(g === undefined ? {} : { graduation_year: g }),
    });
    const hsAfterX = {
      fieldId: 'hs_year',
      code: 'cross_field',
      params: { ruleId: 'hs_after_x' },
    };
    const gradAfterHs = {
      fieldId: 'graduation_year',
      code: 'cross_field',
      params: { ruleId: 'grad_after_hs' },
    };

    const a = await draft.save('education', edu(2010, 2012, 2014));
    expect(a.status, a.text).toBe(200);
    await expectNothingWritten(w, async () => {
      expectInvalid(await draft.save('education', edu(2010, 2011, 2014)), [hsAfterX]);
      expectInvalid(await draft.save('education', edu(2010, 2012, 2013)), [gradAfterHs]);
      expectInvalid(await draft.save('education', edu(2010, 2011, 2012)), [hsAfterX, gradAfterHs]);
      expectInvalid(await draft.save('education', edu(2010, 2012)), [
        { fieldId: 'graduation_year', code: 'required' },
      ]);
    });
  });
});
