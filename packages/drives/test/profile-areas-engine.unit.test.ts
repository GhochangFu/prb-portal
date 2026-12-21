import { describe, expect, it } from 'vitest';
import type { RuleConfig } from '@prb/rules';
import { evaluateCandidate, loadDriveConfig } from '../src/index.js';
import { EFR_PATH, efrBytes, rulesOf } from './support/efr.js';

type Edit = (config: Record<string, unknown>) => void;

function rules(edit?: Edit): RuleConfig {
  const result = loadDriveConfig(efrBytes(edit), EFR_PATH);
  if (!result.ok) {
    expect.fail(JSON.stringify(result.errors));
  }
  return result.rules;
}

const BASE = { birth_date: '2000-06-15', gender: 'M', category: 'G', domicile_state: '36' };

function outcomeOf(
  result: ReturnType<typeof evaluateCandidate>,
  ruleId: string,
): string | undefined {
  return result.rules.find((rule) => rule.ruleId === ruleId)?.outcome;
}

describe('R1-87 the engine reads the area field as each other field', () => {
  it('TC-R1-87-16 a hill area skips the Bengali rule', () => {
    const result = evaluateCandidate(rules(), 'c1', { ...BASE, hill_area: true, bengali: false });
    expect(result.failedRules).toStrictEqual([]);
    expect(result.overall).toBe('eligible');
    expect(result.rules.map((rule) => rule.ruleId)).not.toContain('bengali_required');
  });

  it('TC-R1-87-17 a plain area needs Bengali', () => {
    const without = evaluateCandidate(rules(), 'c1', { ...BASE, hill_area: false, bengali: false });
    expect(outcomeOf(without, 'bengali_required')).toBe('does_not_meet');
    expect(without.overall).toBe('not_eligible');
    const withBengali = evaluateCandidate(rules(), 'c1', {
      ...BASE,
      hill_area: false,
      bengali: true,
    });
    expect(outcomeOf(withBengali, 'bengali_required')).toBe('meets');
    expect(withBengali.overall).toBe('eligible');
  });

  it('TC-R1-87-19 no area value gives unknown', () => {
    const result = evaluateCandidate(rules(), 'c1', { ...BASE, bengali: false });
    expect(outcomeOf(result, 'bengali_required')).toBe('unknown');
    expect(result.overall).toBe('unknown');
  });

  it('TC-R1-87-21 a document can depend on the area field', () => {
    const config = rules((copy) => {
      rulesOf(copy).documents = [
        {
          id: 'hill_certificate',
          label: { en: 'Hill area certificate', bn: 'পার্বত্য এলাকার শংসাপত্র' },
          requiredIf: { op: 'is_true', field: 'hill_area' },
        },
      ];
    });
    const hill = evaluateCandidate(config, 'c1', { ...BASE, hill_area: true, bengali: true });
    const plain = evaluateCandidate(config, 'c1', { ...BASE, hill_area: false, bengali: true });
    expect(hill.requiredDocuments).toStrictEqual(['hill_certificate']);
    expect(plain.requiredDocuments).toStrictEqual([]);
  });
});
