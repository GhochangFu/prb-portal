import { describe, expect, it } from 'vitest';
import { evaluateApplication } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import {
  C1,
  R1,
  c1,
  fieldOf,
  listOf,
  objectOf,
  optionOf,
  parsed,
  s1,
  smallConfig,
  textFields,
} from './support/fixtures.js';

const S1P = parsed(s1());

function run(values: unknown) {
  return evaluateApplication(S1P, values);
}

function rowsOf(config: JsonObject): JsonObject[] {
  return listOf(objectOf(config, 'fee'), 'rows');
}

/** A first row `FX` for the sub-categories `Y` and `E`, with no amount. */
const ROW_FX: JsonObject = {
  id: 'FX',
  when: { op: 'in', field: 'sub_category', values: ['Y', 'E'] },
  applicationFee: 0,
  processingCharge: 0,
  channels: { online: 0 },
};

/** S1 with the category codes `CAT_P` and `CAT_Q` only, and 1 fee row. */
function s4(): JsonObject {
  return s1((config) => {
    fieldOf(config, 'category').options = [
      optionOf('CAT_P', 'Category P', 'শ্রেণি পি'),
      optionOf('CAT_Q', 'Category Q', 'শ্রেণি কিউ'),
    ];
    fieldOf(config, 'ews').showIf = {
      op: 'all',
      of: [
        { op: 'eq', field: 'category', value: 'CAT_P' },
        { op: 'eq', field: 'domicile_state', value: 'WB' },
      ],
    };
    const age = objectOf(config, 'age');
    age.bands = listOf(age, 'bands').filter(
      (b) => b.id !== 'ur_t' && b.id !== 'obc' && b.id !== 'scst_t' && b.id !== 'scst',
    );
    const ur = listOf(age, 'bands').find((b) => b.id === 'ur');
    if (ur === undefined) {
      throw new Error('no band ur');
    }
    ur.when = { op: 'eq', field: 'category', value: 'CAT_P' };
    const first = listOf(objectOf(config, 'eligibility'), 'rules')[0];
    if (first === undefined) {
      throw new Error('no rule');
    }
    first.check = { op: 'in', field: 'category', values: ['CAT_P'] };
    const doc = listOf(config, 'documents')[0];
    if (doc === undefined) {
      throw new Error('no document');
    }
    doc.requiredIf = { op: 'eq', field: 'category', value: 'CAT_Q' };
    objectOf(config, 'fee').rows = [
      {
        id: 'FP',
        when: { op: 'eq', field: 'category', value: 'CAT_P' },
        applicationFee: 4321,
        processingCharge: 0,
        channels: { online: 0 },
      },
    ];
  });
}

describe('TC-R1-09-55 gives the fee by category in integer paise', () => {
  it('UR gives R1.fee', () => {
    expect(run(C1).fee).toEqual({
      ok: true,
      rowId: 'F2',
      applicationFee: 12000,
      processingCharge: 3000,
      channels: [
        { channel: 'online', charge: 0, total: 15000 },
        { channel: 'esahaj', charge: 3000, total: 18000 },
      ],
    });
    expect(run(C1).fee).toEqual(R1.fee);
  });

  it('SC gives the row F1', () => {
    expect(run(c1({ category: 'SC' })).fee).toEqual({
      ok: true,
      rowId: 'F1',
      applicationFee: 0,
      processingCharge: 3000,
      channels: [
        { channel: 'online', charge: 0, total: 3000 },
        { channel: 'esahaj', charge: 3000, total: 6000 },
      ],
    });
  });

  it('OBC-B gives R1.fee', () => {
    expect(run(c1({ category: 'OBC-B' })).fee).toEqual(R1.fee);
  });

  it('gives safe integers only', () => {
    for (const category of ['UR', 'SC', 'OBC-B']) {
      const fee = run(c1({ category })).fee;
      if (!fee.ok) {
        throw new Error('no fee');
      }
      expect(Number.isSafeInteger(fee.applicationFee)).toBe(true);
      expect(Number.isSafeInteger(fee.processingCharge)).toBe(true);
      for (const channel of fee.channels) {
        expect(Number.isSafeInteger(channel.charge)).toBe(true);
        expect(Number.isSafeInteger(channel.total)).toBe(true);
      }
    }
  });
});

describe('TC-R1-09-56 uses the first row that is true', () => {
  const values = c1({
    sub_category: 'Y',
    service_years: 15,
    service_months: 0,
    service_days: 0,
  });

  it('FX first gives FX', () => {
    const config = parsed(
      s1((c) => {
        rowsOf(c).unshift(structuredClone(ROW_FX));
      }),
    );
    expect(evaluateApplication(config, values).fee).toEqual({
      ok: true,
      rowId: 'FX',
      applicationFee: 0,
      processingCharge: 0,
      channels: [{ channel: 'online', charge: 0, total: 0 }],
    });
  });

  it('FX after F2 gives F2', () => {
    const config = parsed(
      s1((c) => {
        rowsOf(c).push(structuredClone(ROW_FX));
      }),
    );
    const fee = evaluateApplication(config, values).fee;
    if (!fee.ok) {
      throw new Error('no fee');
    }
    expect(fee.rowId).toBe('F2');
    expect(fee.channels[0]?.total).toBe(15000);
  });
});

describe('TC-R1-09-57 gives a defined result when no row applies', () => {
  function expectNormal(result: ReturnType<typeof run>) {
    expect(result.eligibility.rules.length).toBeGreaterThan(0);
    expect(Array.isArray(result.visibleFields)).toBe(true);
    expect(Array.isArray(result.requiredDocuments)).toBe(true);
  }

  it('(a) gives no_fee_rule', () => {
    const config = parsed(
      s1((c) => {
        const object = objectOf(c, 'fee');
        object.rows = rowsOf(c).filter((row) => row.id !== 'F1');
      }),
    );
    const result = evaluateApplication(config, c1({ category: 'SC' }));
    expect(result.fee).toEqual({ ok: false, code: 'no_fee_rule', params: {} });
    expectNormal(result);
  });

  it('(b) gives missing_value', () => {
    const result = run(c1({}, ['category']));
    expect(result.fee).toEqual({
      ok: false,
      code: 'missing_value',
      params: { fields: ['category'] },
    });
    expectNormal(result);
  });
});

describe('TC-R1-09-25 (fee) takes the fee from the configuration', () => {
  const config = parsed(s4());

  it('CAT_P gives the row FP', () => {
    expect(evaluateApplication(config, c1({ category: 'CAT_P' })).fee).toEqual({
      ok: true,
      rowId: 'FP',
      applicationFee: 4321,
      processingCharge: 0,
      channels: [{ channel: 'online', charge: 0, total: 4321 }],
    });
  });

  it('UR is not in the list, so the fee is missing_value', () => {
    expect(evaluateApplication(config, c1({ category: 'UR' })).fee).toEqual({
      ok: false,
      code: 'missing_value',
      params: { fields: ['category'] },
    });
  });
});

describe('TC-R1-09-29 (fee) does not use a hidden value for the fee', () => {
  it('gives the row F1 for both candidates', () => {
    const old = c1({
      category: 'SC',
      ews: true,
      criminal_case: false,
      criminal_case_details: 'Case 12/2019',
      sub_category: 'N',
      service_years: 5,
    });
    const clean = c1({ category: 'SC' }, ['ews']);
    for (const values of [old, clean]) {
      const fee = run(values).fee;
      if (!fee.ok) {
        throw new Error('no fee');
      }
      expect(fee.rowId).toBe('F1');
    }
  });
});

describe('TC-R1-09-14 (amounts) adds the largest amounts without an error', () => {
  it('gives the total 300000000', () => {
    const config = parsed(
      smallConfig(textFields(1), {
        fee: {
          rows: [
            {
              id: 'BIG',
              applicationFee: 100000000,
              processingCharge: 100000000,
              channels: { online: 100000000 },
            },
          ],
        },
      }),
    );
    expect(evaluateApplication(config, {}).fee).toEqual({
      ok: true,
      rowId: 'BIG',
      applicationFee: 100000000,
      processingCharge: 100000000,
      channels: [{ channel: 'online', charge: 100000000, total: 300000000 }],
    });
  });
});
