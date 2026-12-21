import * as Drives from '@prb/drives';
import { describe, expect, it, vi } from 'vitest';
import { precheckDrive } from '../src/precheck.js';
import { P_HILL, P_NOADDR, P_OTHER, P_PLAIN, efr } from './support/areas.js';

vi.mock('@prb/drives', async (importOriginal) => {
  const actual = await importOriginal<typeof Drives>();
  return { ...actual, evaluateCandidate: vi.fn(actual.evaluateCandidate) };
});

const UNKNOWN_ROW = {
  ruleId: 'bengali_required',
  outcome: 'unknown',
  reason: 'depends_on_form',
  bandId: null,
};

describe('R1-87 the precheck of a drive with an area field', () => {
  const { rules } = efr();

  it('TC-R1-87-14 a hill subdivision: the Bengali rule does not apply', () => {
    const result = precheckDrive(rules, P_HILL);
    expect(result.rules.map((rule) => rule.ruleId)).not.toContain('bengali_required');
    expect(result.rules.find((rule) => rule.ruleId === 'age')?.outcome).toBe('meets');
    expect(result.overall).toBe('eligible');
    expect(result.onlinePaise).toBe(0);
  });

  it('TC-R1-87-15 a plain subdivision: the Bengali rule depends on the form', () => {
    const result = precheckDrive(rules, P_PLAIN);
    expect(result.rules.find((rule) => rule.ruleId === 'bengali_required')).toStrictEqual(
      UNKNOWN_ROW,
    );
    expect(result.overall).toBe('unknown');
  });

  it('TC-R1-87-18 another state: the Bengali rule depends on the form', () => {
    const result = precheckDrive(rules, P_OTHER);
    expect(result.rules.find((rule) => rule.ruleId === 'bengali_required')).toStrictEqual(
      UNKNOWN_ROW,
    );
  });

  it('TC-R1-87-20 the area field is not a choice of the precheck', () => {
    const spy = vi.mocked(Drives.evaluateCandidate);
    spy.mockClear();
    const result = precheckDrive(rules, P_PLAIN);
    expect(result).toStrictEqual(precheckDrive(rules, P_PLAIN));
    expect(result.rules.find((rule) => rule.ruleId === 'bengali_required')).toStrictEqual(
      UNKNOWN_ROW,
    );
    expect(spy).toHaveBeenCalled();
    for (const [, , values] of spy.mock.calls) {
      expect((values as Record<string, unknown>).hill_area).not.toBe(true);
    }
  });

  it('R1-87 P2 the precheck of facts with no codes gives unknown', () => {
    const result = precheckDrive(rules, P_NOADDR);
    expect(result.rules.find((rule) => rule.ruleId === 'bengali_required')).toStrictEqual(
      UNKNOWN_ROW,
    );
  });
});
