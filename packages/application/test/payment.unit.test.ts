import type { CandidateFee } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import * as formEntry from '../src/form.js';
import * as mainEntry from '../src/index.js';
import { effectiveValues } from '../src/merge.js';
import {
  PAYMENT_STATES,
  isApplicationComplete,
  isPaymentState,
  paymentStateOf,
} from '../src/payment.js';
import type { LoadedDrive } from './support/drives.js';
import {
  DRIVE_CODES,
  EDU_W,
  mixFeeDrive,
  noFeeDrive,
  profileOf,
  repoDrive,
  svcH,
} from './support/drives.js';

// The fee of a candidate of the category, with the stored values of record.unit.test.ts.
function feeOf(drive: LoadedDrive, category: string) {
  const profile = profileOf({ category });
  const stored = { ...profile.values, ...svcH(3, 0, 0), ...EDU_W };
  const { result } = effectiveValues(drive.rules, stored, profile);
  return result;
}

describe('paymentStateOf', () => {
  it('TC-R1-69-01 fee 0 gives not_required', () => {
    expect(paymentStateOf({ rowId: 'fee_full', online: 0 })).toBe('not_required');
    expect(paymentStateOf({ rowId: 'fee_full', online: 0, esahaj: 2300 })).toBe('not_required');
  });

  it('TC-R1-69-02 fee > 0 gives pending; boundary 1 paisa', () => {
    for (const online of [1, 2000, 17000, 27000]) {
      expect(paymentStateOf({ rowId: 'fee_full', online })).toBe('pending');
    }
  });

  it('TC-R1-69-03 no fee row; bad amounts', () => {
    const noRow: CandidateFee = { code: 'no_fee_rule', params: {} };
    const missing: CandidateFee = { code: 'missing_value', params: { fields: [] } };
    expect(paymentStateOf(noRow)).toBe('pending');
    expect(paymentStateOf(missing)).toBe('pending');
    for (const online of [-1, 1.5, Number.NaN]) {
      expect(() => paymentStateOf({ rowId: 'fee_full', online })).toThrow(RangeError);
    }
  });
});

describe('isApplicationComplete', () => {
  it('TC-R1-69-04 the definition of complete', () => {
    const pairs: [string | null, string | null][] = [
      ['submitted', 'not_required'],
      ['submitted', 'paid'],
      ['submitted', 'pending'],
      ['submitted', null],
      ['draft', 'not_required'],
      ['cancelled', 'paid'],
    ];
    expect(pairs.map(([state, payment]) => isApplicationComplete(state, payment))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('the fixtures', () => {
  it('TC-R1-69-05 the fixtures give the expected fees', () => {
    const zero = noFeeDrive();
    const mixed = mixFeeDrive();
    const zeroG = feeOf(zero, 'G');
    const zeroC = feeOf(zero, 'C');
    const mixedG = feeOf(mixed, 'G');
    const mixedC = feeOf(mixed, 'C');
    expect(zeroG.fee).toEqual({ rowId: 'fee_full', online: 0, esahaj: 2300 });
    expect(zeroC.fee).toEqual({ rowId: 'fee_sc_st', online: 0, esahaj: 2300 });
    expect(mixedG.fee).toMatchObject({ rowId: 'fee_full', online: 17000 });
    expect(mixedC.fee).toMatchObject({ rowId: 'fee_sc_st', online: 0 });
    for (const result of [zeroG, zeroC, mixedG, mixedC]) {
      expect(result.overall).toBe('eligible');
    }
    expect(zero.facts.driveCode).toBe('t_nofee_2024');
    expect(mixed.facts.driveCode).toBe('t_mixfee_2024');
  });

  it('TC-R1-69-37 the 4 drive files keep a fee for each category', () => {
    for (const code of DRIVE_CODES) {
      const rows = repoDrive(code).rules.fee.rows;
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        const total = row.applicationFee + row.processingCharge + (row.channels.online ?? 0);
        expect([2000, 17000, 27000]).toContain(total);
        expect(paymentStateOf({ rowId: row.id, online: total })).toBe('pending');
      }
    }
  });
});

describe('the payment states', () => {
  it('R1-69 P4 isPaymentState', () => {
    for (const value of ['pending', 'not_required', 'paid']) {
      expect(isPaymentState(value)).toBe(true);
    }
    for (const value of ['free', '', null, 1]) {
      expect(isPaymentState(value)).toBe(false);
    }
    expect(PAYMENT_STATES).toEqual(['pending', 'not_required', 'paid']);
    expect(formEntry.paymentStateOf).toBe(paymentStateOf);
    expect(mainEntry.paymentStateOf).toBe(paymentStateOf);
  });
});
