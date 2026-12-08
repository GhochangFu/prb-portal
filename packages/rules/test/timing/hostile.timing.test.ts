import { describe, expect, it } from 'vitest';
import { parseRuleConfig } from '../../src/index.js';
import { gettersInput, holesInput } from '../support/hostile.js';

describe('TC-R1-09-19 and TC-R1-09-17 are fast for holes and getters (wall clock)', () => {
  it.each([
    ['holes', holesInput],
    ['getters', gettersInput],
  ])('TC-R1-09-17 ends in less than 1 s for many %s', (_name, make) => {
    const input = make();
    const start = performance.now();
    parseRuleConfig(input);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
