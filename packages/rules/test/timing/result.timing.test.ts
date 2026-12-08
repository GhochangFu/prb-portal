import { describe, expect, it } from 'vitest';
import { evaluateApplication } from '../../src/index.js';
import { c1, parsed, s1 } from '../support/fixtures.js';

const S1P = parsed(s1());

describe('TC-R1-09-64 and TC-R1-09-65 are fast (wall clock)', () => {
  it('TC-R1-09-64 (e) a text of 10,000,000 characters is too long at once', () => {
    const details = 'a'.repeat(10_000_000);
    const start = performance.now();
    evaluateApplication(S1P, c1({ criminal_case: true, criminal_case_details: details }));
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('TC-R1-09-65 (shared arrays) gives the result in less than 2 s', () => {
    const inner = Array<number>(20_001).fill(0);
    const config = { form: { fields: Array<number[]>(20_001).fill(inner) } };
    const start = performance.now();
    evaluateApplication(config as never, {});
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
