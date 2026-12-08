import { describe, expect, it } from 'vitest';
import { parseRuleConfig } from '../../src/index.js';
import type { JsonObject } from '../../src/types.js';
import { chainOfNot, fieldOf, s1, smallConfig, textFields } from '../support/fixtures.js';

/** The time of one `parseRuleConfig` call, in ms. */
function timeOf(input: unknown): number {
  const start = performance.now();
  parseRuleConfig(input);
  return performance.now() - start;
}

function conditionOf(count: number): JsonObject {
  return s1((c) => {
    fieldOf(c, 'husband_name').showIf = {
      op: 'any',
      of: Array.from({ length: count }, () => ({ op: 'eq', field: 'gender', value: 'F' })),
    };
  });
}

function labelOf(length: number): JsonObject {
  return s1((c) => {
    fieldOf(c, 'religion').label = { en: 'Religion', bn: 'অ'.repeat(length) };
  });
}

describe('TC-R1-09-16 is fast (wall clock)', () => {
  it.each([[17], [100_000]])('refuses depth %i in less than 1 s', (depth) => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = chainOfNot(depth, {
        op: 'eq',
        field: 'gender',
        value: 'F',
      });
    });
    expect(timeOf(config)).toBeLessThan(1000);
  });
});

describe('TC-R1-09-17 is fast (wall clock)', () => {
  it('TC-R1-09-17 (a) 500 fields in less than 1 s', () => {
    expect(timeOf(smallConfig(textFields(500)))).toBeLessThan(1000);
  });

  it('TC-R1-09-17 (b) 501 fields in less than 1 s', () => {
    expect(timeOf(smallConfig(textFields(501)))).toBeLessThan(1000);
  });

  it('TC-R1-09-17 (c) a condition of 20,001 nodes in less than 1 s', () => {
    expect(timeOf(conditionOf(20_001))).toBeLessThan(1000);
  });

  it('TC-R1-09-17 (c) a condition list of 30,000 entries in less than 1 s', () => {
    expect(timeOf(conditionOf(30_000))).toBeLessThan(1000);
  });

  it('TC-R1-09-17 (c) 4 conditions of 6,000 nodes in less than 1 s', () => {
    const half = (): JsonObject => ({
      op: 'any',
      of: Array.from({ length: 6_000 }, () => ({ op: 'eq', field: 'gender', value: 'F' })),
    });
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = half();
      fieldOf(c, 'ews').showIf = half();
      fieldOf(c, 'service_years').showIf = half();
      fieldOf(c, 'service_months').showIf = half();
    });
    expect(timeOf(config)).toBeLessThan(1000);
  });

  it('TC-R1-09-17 (c) 20,001 fields that share one array in less than 1 s', () => {
    const inner = Array<number>(20_001).fill(0);
    const config = { form: { fields: Array<number[]>(20_001).fill(inner) } };
    expect(timeOf(config)).toBeLessThan(1000);
  });

  it('TC-R1-09-17 (d) a label of 200 code points in less than 1 s', () => {
    expect(timeOf(labelOf(200))).toBeLessThan(1000);
  });

  it('TC-R1-09-17 (e) a label of 201 code points in less than 1 s', () => {
    expect(timeOf(labelOf(201))).toBeLessThan(1000);
  });
});
