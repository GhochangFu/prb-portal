// The public fee of a drive (R1-97): the lowest and the highest online total of the fee rows.
import { describe, expect, it } from 'vitest';
import { publicFeeOf } from '../src/public/fee.js';
import { repoDrive } from './support/drives.js';
import { feeRowsOf, testDrive } from './support/public.js';

describe('the public fee', () => {
  it('TC-R1-97-14 the public fee has the lowest and the highest online total', () => {
    expect(publicFeeOf(repoDrive('kp_cons_2024').rules)).toStrictEqual({
      minPaise: 2000,
      maxPaise: 17000,
    });
    expect(publicFeeOf(repoDrive('wbp_si_2024').rules)).toStrictEqual({
      minPaise: 2000,
      maxPaise: 27000,
    });

    const free = testDrive('t_free', (config) => {
      const rows = feeRowsOf(config);
      const first = rows[0];
      if (first === undefined) throw new Error('no fee row');
      first.applicationFee = 0;
      first.processingCharge = 0;
      first.channels.online = 0;
      rows.splice(1);
    });
    expect(publicFeeOf(free.rules)).toStrictEqual({ minPaise: 0, maxPaise: 0 });

    // Each row has the total 17000, with 3 different parts.
    const one = testDrive('t_one', (config) => {
      for (const [index, row] of feeRowsOf(config).entries()) {
        row.applicationFee = 15000 - index * 100;
        row.processingCharge = 1500;
        row.channels.online = 500 + index * 100;
      }
    });
    expect(publicFeeOf(one.rules)).toStrictEqual({ minPaise: 17000, maxPaise: 17000 });

    // "No fee" only when each row has the total 0.
    const part = testDrive('t_part', (config) => {
      const first = feeRowsOf(config)[0];
      if (first === undefined) throw new Error('no fee row');
      first.processingCharge = 0;
    });
    expect(publicFeeOf(part.rules)).toStrictEqual({ minPaise: 0, maxPaise: 17000 });
  });

  it('TC-R1-97-14 (online) a row with no online channel does not count, and no such row gives null', () => {
    const row = (id: string, applicationFee: number, channels: Record<string, number>) => ({
      id,
      applicationFee,
      processingCharge: 2000,
      channels,
    });
    expect(publicFeeOf({ fee: { rows: [row('a', 15000, { esahaj: 2300 })] } })).toBeNull();
    expect(publicFeeOf({ fee: { rows: [] } })).toBeNull();
    expect(
      publicFeeOf({
        fee: { rows: [row('a', 0, { esahaj: 0 }), row('b', 15000, { online: 100, esahaj: 1 })] },
      }),
    ).toStrictEqual({ minPaise: 17100, maxPaise: 17100 });
    // The function gets only the rules: no category value.
    expect(publicFeeOf).toHaveLength(1);
  });
});
