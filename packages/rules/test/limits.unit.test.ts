import { describe, expect, it } from 'vitest';
import { CONDITION_OPS, FIELD_TYPES, FORMAT_NAMES, LIMITS } from '../src/index.js';
import { RESERVED_NAMES } from '../src/limits.js';

describe('limits and fixed lists', () => {
  it('exports the limits of the plan', () => {
    expect(LIMITS.conditionDepth).toBe(16);
    expect(LIMITS.conditionNodes).toBe(20_000);
    expect(LIMITS.amount).toBe(100_000_000);
  });

  it('exports the lists without a duplicate', () => {
    for (const list of [FIELD_TYPES, FORMAT_NAMES, CONDITION_OPS, RESERVED_NAMES]) {
      expect(new Set(list).size).toBe(list.length);
    }
    expect(FIELD_TYPES).toHaveLength(5);
    expect(FORMAT_NAMES).toHaveLength(5);
    expect(CONDITION_OPS).toHaveLength(13);
    expect(RESERVED_NAMES).toHaveLength(7);
  });
});
