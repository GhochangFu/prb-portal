import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateApplication, parseRuleConfig } from '../src/index.js';
import { C1, R1, S1_FIELD_IDS, c1, parsed, s1 } from './support/fixtures.js';
import { mulberry32, randomJson } from './support/random.js';
import { s4Config } from './support/vector-source.js';

const KEYS = [
  'configVersion',
  'valuesUsed',
  'visibleFields',
  'requiredFields',
  'fieldErrors',
  'eligibility',
  'fee',
  'requiredDocuments',
];

const S1P = parsed(s1());

function err(path: string, code: string, params: Record<string, unknown> = {}) {
  return { path, code, params };
}

/** Freezes the value and all objects in it (a loop with a stack). */
function deepFreeze<T>(value: T): T {
  const stack: unknown[] = [value];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    if (typeof item === 'object' && item !== null && !Object.isFrozen(item)) {
      Object.freeze(item);
      stack.push(...(Object.values(item) as unknown[]));
    }
  }
  return value;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('TC-R1-09-58 gives the whole result', () => {
  it('TC-R1-09-58 gives exactly the 8 keys', () => {
    const result = evaluateApplication(S1P, C1);
    expect(Object.keys(result)).toEqual(KEYS);
    expect(result).toEqual(R1);
  });
});

describe('TC-R1-09-59 takes no result from the input', () => {
  it('TC-R1-09-59 takes no result from the input', () => {
    const result = evaluateApplication(
      S1P,
      c1({ fee: 0, eligible: true, overall: 'eligible', bandId: 'ex_ye' }),
    );
    expect(result.fieldErrors).toEqual([
      err('values.bandId', 'unknown_field'),
      err('values.eligible', 'unknown_field'),
      err('values.fee', 'unknown_field'),
      err('values.overall', 'unknown_field'),
    ]);
    expect(result.fee).toEqual(R1.fee);
    expect(result.eligibility).toEqual(R1.eligibility);

    const old = evaluateApplication(S1P, c1({ birth_date: '1990-01-01' }));
    expect(old.eligibility.rules[0]?.outcome).toBe('does_not_meet');
    expect(old.eligibility.overall).toBe('not_eligible');
  });
});

describe('TC-R1-09-60 is deterministic and keeps no state', () => {
  it('TC-R1-09-60 is deterministic and keeps no state', async () => {
    vi.useFakeTimers();
    const ClockDate = globalThis.Date;
    const counts = { construct: 0, now: 0, random: 0 };
    let constructed = 0;
    class CountingDate extends ClockDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) {
          constructed += 1;
          super();
        } else {
          super(...(args as [number]));
        }
      }
    }
    const now = vi.spyOn(ClockDate, 'now');
    const random = vi.spyOn(Math, 'random');
    vi.stubGlobal('Date', CountingDate);

    /** Runs the engine and adds the calls of the clock and of the random source to `counts`. */
    function run(config: unknown, values: unknown): string {
      now.mockClear();
      random.mockClear();
      const before = constructed;
      const text = JSON.stringify(evaluateApplication(config as never, values));
      counts.construct += constructed - before;
      counts.now += now.mock.calls.length;
      counts.random += random.mock.calls.length;
      return text;
    }

    const texts: string[] = [];
    for (const time of ['1970-01-02T00:00:00Z', '2024-01-01T00:00:00Z', '2099-12-31T23:59:59Z']) {
      vi.setSystemTime(new ClockDate(time));
      texts.push(run(s1(), c1()));
    }
    expect(texts[1]).toBe(texts[0]);
    expect(texts[2]).toBe(texts[0]);

    const first = run(s1(), c1());
    run(s4Config(), c1());
    const third = run(s1(), c1());
    expect(third).toBe(first);

    const together = await Promise.all([
      Promise.resolve().then(() => run(s1(), c1())),
      Promise.resolve().then(() => run(s1(), c1())),
    ]);
    expect(together[0]).toBe(first);
    expect(together[1]).toBe(first);

    expect(counts).toEqual({ construct: 0, now: 0, random: 0 });
  });
});

describe('TC-R1-09-61 does not change its inputs', () => {
  it('TC-R1-09-61 does not change its inputs', () => {
    const config = s1();
    const values = c1();
    const configBefore = structuredClone(config);
    const valuesBefore = structuredClone(values);
    const parsedResult = parseRuleConfig(config);
    if (!parsedResult.ok) {
      expect.fail('S1 is not accepted');
    }
    const normal = evaluateApplication(parsedResult.config, values);
    expect(config).toEqual(configBefore);
    expect(values).toEqual(valuesBefore);

    const frozenConfig = deepFreeze(s1());
    const frozenValues = deepFreeze(c1());
    let frozenParse: unknown;
    let frozenResult: unknown;
    let fromRaw: unknown;
    expect(() => {
      frozenParse = parseRuleConfig(frozenConfig);
      const frozenParsed = parseRuleConfig(frozenConfig);
      if (!frozenParsed.ok) {
        throw new Error('frozen S1 is not accepted');
      }
      frozenResult = evaluateApplication(frozenParsed.config, frozenValues);
      fromRaw = evaluateApplication(frozenConfig as never, frozenValues);
    }).not.toThrow();
    expect(frozenParse).toEqual(parsedResult);
    expect(frozenResult).toEqual(normal);
    expect(fromRaw).toEqual(normal);
  });
});

describe('TC-R1-09-64 is safe with hostile values', () => {
  it('TC-R1-09-64 (a) __proto__ is an unknown key and pollutes nothing', () => {
    const plain = JSON.stringify(C1);
    expect(plain.startsWith('{')).toBe(true);
    const text = `{"__proto__":{"polluted":"yes"},${plain.slice(1)}`;
    const result = evaluateApplication(S1P, JSON.parse(text));
    expect(result.fieldErrors).toEqual([err('values.__proto__', 'unknown_field')]);
    expect(Object.keys(result.valuesUsed)).not.toContain('__proto__');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('TC-R1-09-64 (b) constructor and toString are unknown keys', () => {
    const result = evaluateApplication(S1P, c1({ constructor: 'x', toString: 'y' }));
    expect(result.fieldErrors).toEqual([
      err('values.constructor', 'unknown_field'),
      err('values.toString', 'unknown_field'),
    ]);
    expect(Object.hasOwn(result.valuesUsed, 'constructor')).toBe(false);
    expect(Object.hasOwn(result.valuesUsed, 'toString')).toBe(false);
  });

  it('TC-R1-09-64 (c) an object nested 100,000 levels is the wrong type', () => {
    let node: Record<string, unknown> = {};
    for (let level = 0; level < 100_000; level += 1) {
      node = { x: node };
    }
    const result = evaluateApplication(
      S1P,
      c1({ criminal_case: true, criminal_case_details: node }),
    );
    expect(result.fieldErrors).toEqual([err('values.criminal_case_details', 'wrong_type')]);
  });

  it('TC-R1-09-64 (d) more than 1,000 keys is too large', () => {
    const extra: Record<string, unknown> = {};
    for (let index = 0; index < 1001 - Object.keys(C1).length; index += 1) {
      extra[`x${String(index)}`] = index;
    }
    const values = c1(extra);
    expect(Object.keys(values)).toHaveLength(1001);
    expect(evaluateApplication(S1P, values).fieldErrors).toEqual([err('values', 'too_large')]);
  });

  it('TC-R1-09-64 (e) a text of 10,000,000 characters is too long at once', () => {
    const details = 'a'.repeat(10_000_000);
    const start = performance.now();
    const result = evaluateApplication(
      S1P,
      c1({ criminal_case: true, criminal_case_details: details }),
    );
    const time = performance.now() - start;
    expect(result.fieldErrors).toEqual([
      err('values.criminal_case_details', 'too_long', { max: 500 }),
    ]);
    expect(time).toBeLessThan(200);
  });

  it('TC-R1-09-64 gives 1 error for all keys longer than 64 units', () => {
    const result = evaluateApplication(S1P, c1({ ['k'.repeat(65)]: 1, ['k'.repeat(70)]: 2 }));
    expect(result.fieldErrors).toEqual([err('values', 'unknown_field')]);
  });

  it('TC-R1-09-64 does not call a getter', () => {
    const getter = vi.fn(() => 'Rahim Sheikh');
    const values = c1();
    Object.defineProperty(values, 'full_name', { get: getter, enumerable: true });
    const result = evaluateApplication(S1P, values);
    expect(result.fieldErrors).toEqual([err('values.full_name', 'wrong_type')]);
    expect(getter).toHaveBeenCalledTimes(0);
  });

  it('TC-R1-09-64 gives the invalid_config result for a Proxy whose traps throw', () => {
    const trap = (): never => {
      throw new Error('trap');
    };
    const hostile: object = new Proxy(
      {},
      {
        get: trap,
        has: trap,
        ownKeys: trap,
        getOwnPropertyDescriptor: trap,
        getPrototypeOf: trap,
      },
    );
    const result = evaluateApplication(S1P, hostile);
    expect(Object.keys(result)).toEqual(KEYS);
    expect(result.fieldErrors).toEqual([err('config', 'invalid_config')]);
  });
});

/** 1,000 random value objects. The keys come from S1 and from a list of other keys. */
function randomValueObjects(seed: number): unknown[] {
  const next = mulberry32(seed);
  const otherKeys = ['__proto__', 'constructor', 'toString', 'x', 'বাংলা', 'k'.repeat(70)];
  const nestedKeys = [...S1_FIELD_IDS, 'op', 'of', 'when', 'value'];
  const list: unknown[] = [];
  for (let index = 0; index < 1000; index += 1) {
    const values: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(C1)) {
      if (next() < 0.5) {
        values[key] = value;
      }
    }
    const count = Math.floor(next() * 12);
    for (let k = 0; k < count; k += 1) {
      const key =
        next() < 0.7
          ? (S1_FIELD_IDS[Math.floor(next() * S1_FIELD_IDS.length)] ?? 'x')
          : (otherKeys[Math.floor(next() * otherKeys.length)] ?? 'x');
      Object.defineProperty(values, key, {
        value: randomJson(next, Math.floor(next() * 51), nestedKeys),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    list.push(values);
  }
  return list;
}

describe('TC-R1-09-65 never throws on random values', () => {
  it('TC-R1-09-65 never throws on random values', () => {
    const run = (): unknown[] =>
      randomValueObjects(20261208).map((values) => {
        const result = evaluateApplication(S1P, values);
        expect(Object.keys(result)).toHaveLength(8);
        return result;
      });
    const first = run();
    const second = run();
    expect(first).toHaveLength(1000);
    expect(second).toEqual(first);
  });

  it('TC-R1-09-65 (shared arrays) gives invalid_config fast and does not throw', () => {
    const inner = Array<number>(20_001).fill(0);
    const config = { form: { fields: Array<number[]>(20_001).fill(inner) } };
    const start = performance.now();
    const result = evaluateApplication(config as never, {});
    expect(performance.now() - start).toBeLessThan(2000);
    expect(result.fieldErrors).toEqual([err('config', 'invalid_config')]);
    expect(result.fee).toEqual({ ok: false, code: 'invalid_config', params: {} });
  });
});
