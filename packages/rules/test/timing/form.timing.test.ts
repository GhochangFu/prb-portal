import { describe, expect, it } from 'vitest';
import { evaluateApplication } from '../../src/index.js';
import { c1, fieldConfig, localText, parsed, s1, smallConfig } from '../support/fixtures.js';

const S1P = parsed(s1());

function err(id: string, code: string, params: Record<string, unknown> = {}) {
  return { path: `values.${id}`, code, params };
}

describe('TC-R1-09-36 pattern rules are fast (wall clock)', () => {
  it('TC-R1-09-36 stops a name of 100,000 characters at the length check', () => {
    const start = performance.now();
    evaluateApplication(S1P, c1({ full_name: `${'a'.repeat(100_000)}!` }));
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('TC-R1-09-36 stops an email of 100,000 characters at the length check', () => {
    const config = parsed(
      smallConfig([
        fieldConfig('email', 'main', 'text', localText('Email', 'ইমেল'), false, {
          maxLength: 254,
          format: 'email',
        }),
      ]),
    );
    const start = performance.now();
    evaluateApplication(config, { email: `${'a'.repeat(100_000)}@` });
    expect(performance.now() - start).toBeLessThan(200);
  });

  it.each([
    ['name_en', 'a ', 'a!'],
    ['name_bn', 'ক ', 'ক!'],
    ['mobile_in', 'a.', 'a!'],
    ['pin_in', 'a.', 'a!'],
    ['email', 'a.', 'a!'],
  ])('TC-R1-09-36 ends fast for backtracking text in %s', (format, unit, tail) => {
    const config = parsed(
      smallConfig([
        fieldConfig('t', 'main', 'text', localText('T', 'টি'), false, { maxLength: 2000, format }),
      ]),
    );
    const t = `${unit.repeat(999)}${tail}`;
    const start = performance.now();
    const result = evaluateApplication(config, { t });
    expect(performance.now() - start).toBeLessThan(200);
    expect(result.fieldErrors).toEqual([err('t', 'format')]);
  });
});
