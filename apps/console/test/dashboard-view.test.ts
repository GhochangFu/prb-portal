import { formatNumber } from '@prb/ui';
import { describe, expect, it } from 'vitest';
import {
  calculatedText,
  figuresOf,
  formatIstTime,
  STALE_SECONDS,
  staleText,
  updatedText,
  valueLabel,
} from '../lib/dashboard-view.js';

const T0 = new Date('2026-12-08T10:00:00.000Z');

function before(seconds: number): string {
  return new Date(T0.getTime() - seconds * 1000).toISOString();
}

const KPSI26_BODY = {
  driveCode: 'kpsi26',
  calculatedAt: '2026-12-08T09:59:30.000Z',
  applications: 165,
  byStage: [{ value: 'application', count: 165 }],
  byState: [
    { value: 'submitted', count: 155 },
    { value: 'draft', count: 10 },
  ],
  byCategory: [
    { value: 'GEN', count: 127 },
    { value: 'SC', count: 35 },
    { value: null, count: 3 },
  ],
  byGender: [
    { value: 'M', count: 120 },
    { value: 'F', count: 42 },
    { value: null, count: 3 },
  ],
  byDistrict: [
    { value: 'DJL', count: 120 },
    { value: 'KOL', count: 42 },
    { value: null, count: 3 },
  ],
  byPost: [
    { value: 'SI', count: 162 },
    { value: null, count: 3 },
  ],
};

describe('dashboard view functions', () => {
  it('TC-R1-24-59 (function) shows the old-figures text only after 300 s', () => {
    expect(STALE_SECONDS).toBe(300);
    expect(staleText(before(0), T0)).toBeUndefined();
    expect(staleText(before(300), T0)).toBeUndefined();
    // T0-301 is 15:24:59 IST: the text shows the minute of the time, not a rounded minute.
    expect(staleText(before(301), T0)).toBe(
      'These figures were calculated at 15:24 IST. The calculation has not run since then.',
    );
  });

  it('TC-R1-24-60 gives the time of the figures in Asia/Kolkata, also at the end of a day', () => {
    expect(calculatedText('2026-12-08T09:59:30.000Z')).toBe(
      'Calculated at 15:29 IST on 8 December 2026',
    );
    expect(calculatedText('2026-12-08T18:29:59.000Z')).toBe(
      'Calculated at 23:59 IST on 8 December 2026',
    );
    expect(calculatedText('2026-12-08T18:30:00.000Z')).toBe(
      'Calculated at 00:00 IST on 9 December 2026',
    );
    expect(formatIstTime('2026-12-08T18:30:00.000Z')).toBe('00:00');
    expect(updatedText('2026-12-08T09:59:30.000Z')).toBe('Figures updated at 15:29 IST.');
  });

  it('TC-R1-24-66 labels a state with a word, and formats a count with Indian grouping', () => {
    expect(valueLabel('state', 'draft')).toBe('Draft');
    expect(valueLabel('state', 'submitted')).toBe('Submitted');
    expect(valueLabel('state', 'under_review')).toBe('under_review');
    expect(valueLabel('state', null)).toBe('Not given');
    expect(valueLabel('other', 'GEN')).toBe('GEN');
    expect(valueLabel('other', 'draft')).toBe('draft');
    expect(valueLabel('other', null)).toBe('Not given');
    expect([0, 999, 1000, 100000, 1234567].map((n) => formatNumber(n))).toEqual([
      '0',
      '999',
      '1,000',
      '1,00,000',
      '12,34,567',
    ]);
  });

  it('TC-R1-162-03 shows the name of a value, and the code when there is no name', () => {
    expect(valueLabel('other', 'G', 'Unreserved (UR)')).toBe('Unreserved (UR)');
    expect(valueLabel('other', '8', 'Darjeeling')).toBe('Darjeeling');
    expect(valueLabel('other', '999', undefined)).toBe('999');
    expect(valueLabel('other', null, undefined)).toBe('Not given');
  });

  it('TC-R1-165-01 a district without a code is an address in another state', () => {
    expect(valueLabel('district', null)).toBe('Other state');
    expect(valueLabel('district', '8', 'Darjeeling')).toBe('Darjeeling');
    expect(valueLabel('district', '999')).toBe('999');
    for (const dimension of ['state', 'other'] as const) {
      expect(valueLabel(dimension, null)).toBe('Not given');
    }
  });

  it('TC-R1-24-67 (function) the figures are only counts of the statistics', () => {
    const figures = figuresOf(KPSI26_BODY);
    expect(figures).toEqual([
      { label: 'Applications', count: 165 },
      { label: 'Submitted', count: 155 },
      { label: 'Draft', count: 10 },
    ]);
    const labels = figures.map((f) => f.label);
    for (const invented of ['Registrations', 'Fee confirmed', 'Payments']) {
      expect(labels).not.toContain(invented);
    }
    // No figure has a value of today: the statistics have no count of today.
    for (const figure of figures) expect(Object.keys(figure)).toEqual(['label', 'count']);
  });
});
