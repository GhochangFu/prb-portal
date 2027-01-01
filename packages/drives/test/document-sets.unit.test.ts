// R1-156: the drive check of the PDF uses the documents that 1 application can need together.
import type { RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { applicationPartsOf, documentSetsOf } from '../src/document-sets.js';
import { loadDriveConfigText } from '../src/loader.js';
import { documentsDriveEdit } from './support/documents-table.js';
import type { JsonObject } from './support/edit.js';
import { efrConfig, errorsOf } from './support/pdf-block.js';

type Need = RuleConfig['documents'][number]['requiredIf'];
const LABEL = { en: 'Text', bn: 'পাঠ' };
const list = (id: string, codes: string[]) => ({
  id,
  type: 'pick_list',
  options: codes.map((code) => ({ code, label: LABEL })),
});
const FIELDS = [
  list('category', ['G', 'O', 'C']),
  list('claim', ['none', 'x', 'y']),
  { id: 'ews', type: 'yes_no' },
  { id: 'issued', type: 'date' },
];

function setsOf(needs: Record<string, Need>, fields: object[] = FIELDS): string[] {
  const documents = Object.entries(needs).map(([id, requiredIf]) => ({
    id,
    label: LABEL,
    ...(requiredIf === undefined ? {} : { requiredIf }),
  }));
  const rules = { form: { fields }, documents } as unknown as RuleConfig;
  return documentSetsOf(rules)
    .map((set) => set.map(({ id }) => id).join())
    .sort();
}
const claim = (value: string): Need => ({ op: 'eq', field: 'claim', value });
const ews: Need = { op: 'is_true', field: 'ews' };

describe('TC-R1-156-01 the documents that 1 application can need together', () => {
  it('documents of 2 options of 1 list are never together', () => {
    expect(setsOf({ always: undefined, x: claim('x'), y: claim('y'), ews })).toEqual([
      'always,x,ews',
      'always,y,ews',
    ]);
  });

  it('a condition on a date or another open field can always be true', () => {
    const old: Need = {
      op: 'all',
      of: [
        { op: 'eq', field: 'category', value: 'O' },
        { op: 'lt', field: 'issued', value: '2026-04-01' },
      ],
    };
    expect(setsOf({ caste: { op: 'in', field: 'category', values: ['O', 'C'] }, old })).toEqual([
      'caste,old',
    ]);
    expect(setsOf({ old, late: { op: 'not', of: old } })).toEqual(['old,late']);
  });

  it('any and not: the same result as the rule engine', () => {
    const notX: Need = { op: 'not', of: claim('x') as NonNullable<Need> };
    const either: Need = { op: 'any', of: [claim('x'), claim('y')] as NonNullable<Need>[] };
    expect(setsOf({ x: claim('x'), notX, either })).toEqual(['notX,either', 'x,either']);
  });

  it('a field with no value counts: a document that is needed only then is in a set', () => {
    const unset: Need = { op: 'not', of: { op: 'is_set', field: 'claim' } };
    expect(setsOf({ x: claim('x'), unset })).toEqual(['unset', 'x']);
  });

  it('too many combinations: all documents together, as before', () => {
    const many = Array.from({ length: 16 }, (_, i) => list(`f${String(i)}`, ['a', 'b', 'c']));
    const needs = Object.fromEntries(
      many.map(({ id }, i): [string, Need] => [
        `d${String(i)}`,
        { op: 'eq', field: id, value: 'a' },
      ]),
    );
    const both = { ...needs, other: { op: 'eq', field: 'f0', value: 'b' } as Need };
    expect(setsOf(both, many)).toEqual([Object.keys(both).join()]);
  });

  it('TC-R1-166-01 options with the same effect count 1 time: 12 lists are not too many', () => {
    const many = Array.from({ length: 12 }, (_, i) => list(`f${String(i)}`, ['a', 'b', 'c', 'd']));
    const needs = Object.fromEntries(
      many.map(({ id }, i): [string, Need] => [
        `d${String(i)}`,
        { op: 'eq', field: id, value: 'a' },
      ]),
    );
    const other: Need = { op: 'eq', field: 'f0', value: 'b' };
    const ids = Object.keys(needs);
    expect(setsOf({ ...needs, other }, many)).toEqual(
      [ids.join(), [...ids.slice(1), 'other'].join()].sort(),
    );
  });

  it('no documents: 1 empty set', () => {
    expect(setsOf({})).toEqual(['']);
  });
});

describe('TC-R1-166-02 the lines that 1 application can print together', () => {
  const field = (id: string, showIf?: Need) => ({ id, type: 'text', maxLength: 5, showIf });
  const line = (id: string, hidden: 'omit' | 'not_applicable' = 'omit') => ({
    field: id,
    label: LABEL,
    hidden,
  });
  it('omitted lines of 2 options are never together; the other lines always print', () => {
    const rules = {
      form: {
        fields: [
          ...FIELDS,
          field('always'),
          field('years', claim('x')),
          field('event', claim('y')),
          field('shown', claim('y')),
        ],
      },
      documents: [{ id: 'paper', label: LABEL, requiredIf: claim('x') }],
    } as unknown as RuleConfig;
    const lines = [line('always'), line('years'), line('event'), line('shown', 'not_applicable')];
    const parts = applicationPartsOf(rules, lines).map((part) =>
      [...part.documents.map(({ id }) => id), ...part.lines.map((item) => item.field)].join(),
    );
    expect(parts.sort()).toEqual(['always,event,shown', 'paper,always,years,shown']);
  });
});

/** The test drive with 6 more certificates: each for its own option of 1 list, or all for `all`. */
function driveWith(oneChoice: boolean): JsonObject {
  return efrConfig((config) => {
    documentsDriveEdit()(config);
    const rules = config.rules as {
      form: { fields: JsonObject[] };
      documents: { id: string; label: object; requiredIf?: object; details?: string[] }[];
    };
    const codes = ['none', 'a', 'b', 'c', 'd', 'e', 'f'];
    rules.form.fields.push({
      id: 'claim',
      section: 'service',
      type: 'pick_list',
      label: LABEL,
      required: true,
      options: codes.map((code) => ({ code, label: LABEL })),
    });
    for (const code of codes.slice(1)) {
      const requiredIf = oneChoice
        ? { op: 'eq', field: 'claim', value: code }
        : { op: 'ne', field: 'claim', value: 'none' };
      const field = { section: 'certificates', label: LABEL, required: true, showIf: requiredIf };
      rules.form.fields.push(
        { ...field, id: `claim_${code}_no`, type: 'text', maxLength: 30 },
        { ...field, id: `claim_${code}_authority`, type: 'text', maxLength: 60 },
      );
      rules.documents.push({
        id: `claim_${code}`,
        label: { en: 'Certificate of the claim of the candidate', bn: 'পরীক্ষা' },
        requiredIf,
        details: [`claim_${code}_no`, `claim_${code}_authority`],
      });
    }
  });
}
const load = (config: JsonObject) =>
  loadDriveConfigText(JSON.stringify(config), { layoutCheck: true });

describe('TC-R1-156-02 the drive check of the 2 pages', () => {
  it('18 documents with 1 choice of 6 are good', () => {
    expect(errorsOf(load(driveWith(true)))).toEqual([]);
  });

  it('18 documents that 1 application needs together are refused', () => {
    expect(errorsOf(load(driveWith(false)))).toEqual([
      { path: 'pdf', code: 'legacy_layout_overflow', params: {} },
    ]);
  });
});
