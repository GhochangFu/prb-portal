import { describe, expect, it } from 'vitest';
import { parseRuleConfig } from '../../src/index.js';
import { fewGettersInput, fewHolesInput, gettersInput, holesInput } from '../support/hostile.js';

describe('TC-R1-09-19 hostile input (holes, getters) is fast (wall clock)', () => {
  it.each([
    ['holes', holesInput],
    ['getters', gettersInput],
    ['holes (under the copy budget)', fewHolesInput],
    ['getters (under the copy budget)', fewGettersInput],
  ])(
    'TC-R1-09-19 hostile input (holes, getters) ends in less than 2 s for many %s',
    (_name, make) => {
      const input = make();
      const start = performance.now();
      parseRuleConfig(input);
      expect(performance.now() - start).toBeLessThan(2000);
    },
  );
});
