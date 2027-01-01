// R1-153 part 1: the optional keys `notFuture` (a date field), `caption` and `details` (a
// document), and the day as an input of the engine.
import { describe, expect, it } from 'vitest';
import { evaluateApplication, parseRuleConfig } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import { parsed, smallConfig } from './support/fixtures.js';

const ALL = ['paper_no', 'paper_date', 'paper_by'];
const label = (en: string): JsonObject => ({ en, bn: en });

function field(id: string, type: string, extra: JsonObject = {}): JsonObject {
  return { id, section: 'details', type, required: true, label: label(id), ...extra };
}

/** 1 section `main` with a yes/no field and 1 section `details` with the 3 details of a paper. */
function config(change: (root: JsonObject) => void = () => undefined): JsonObject {
  const root = smallConfig(
    [
      field('has_paper', 'yes_no', { section: 'main' }),
      field('paper_no', 'text', { maxLength: 60 }),
      field('paper_date', 'date', { notFuture: true }),
      field('paper_by', 'text', { maxLength: 120 }),
    ],
    {
      documents: [
        {
          id: 'paper',
          label: label('Paper'),
          caption: label('Only this form.'),
          details: ['paper_no', 'paper_date', 'paper_by'],
        },
        { id: 'other', label: label('Other') },
      ],
    },
  );
  (root.form as { sections: JsonObject[] }).sections.push({
    id: 'details',
    title: label('Details'),
  });
  change(root);
  return root;
}

function errorsOf(change: (root: JsonObject) => void): { path: string; code: string }[] {
  const result = parseRuleConfig(config(change));
  return result.ok ? [] : result.errors.map(({ path, code }) => ({ path, code }));
}

const fieldsOf = (root: JsonObject): JsonObject[] => (root.form as { fields: JsonObject[] }).fields;
const documentsOf = (root: JsonObject): JsonObject[] => root.documents as JsonObject[];

describe('R1-153 the new keys of the rule file', () => {
  it('TC-R1-153-01 the 3 keys are accepted and kept; a wrong notFuture is an error', () => {
    const rules = parsed(config());
    expect(rules.form.fields[2]).toMatchObject({ type: 'date', notFuture: true });
    expect(rules.documents[0]).toMatchObject({
      caption: { en: 'Only this form.', bn: 'Only this form.' },
      details: ['paper_no', 'paper_date', 'paper_by'],
    });
    expect(rules.documents[1]).not.toHaveProperty('details');
    expect(rules.documents[1]).not.toHaveProperty('caption');
    expect(
      errorsOf((root) => Object.assign(fieldsOf(root)[2] ?? {}, { notFuture: 'yes' })),
    ).toEqual([{ path: 'form.fields[2].notFuture', code: 'invalid_value' }]);
    expect(errorsOf((root) => Object.assign(fieldsOf(root)[1] ?? {}, { notFuture: true }))).toEqual(
      [{ path: 'form.fields[1].notFuture', code: 'unknown_key' }],
    );
  });

  it.each<[string, (root: JsonObject) => void, string, string]>([
    [
      'an unknown field',
      (root) => Object.assign(documentsOf(root)[0] ?? {}, { details: ['nothing', ...ALL] }),
      'documents[0].details[0]',
      'unknown_field',
    ],
    [
      'a repeated field',
      (root) => Object.assign(documentsOf(root)[0] ?? {}, { details: [...ALL, 'paper_no'] }),
      'documents[0].details[3]',
      'duplicate',
    ],
    [
      'a field of 2 documents',
      (root) => Object.assign(documentsOf(root)[1] ?? {}, { details: ['paper_by'] }),
      'documents[1].details[0]',
      'duplicate',
    ],
    [
      'a yes_no field',
      (root) => {
        fieldsOf(root).push(field('paper_ok', 'yes_no'));
        Object.assign(documentsOf(root)[1] ?? {}, { details: ['paper_ok'] });
      },
      'documents[1].details[0]',
      'not_text_or_date',
    ],
    [
      'an empty list',
      (root) => Object.assign(documentsOf(root)[1] ?? {}, { details: [] }),
      'documents[1].details',
      'invalid_value',
    ],
    [
      'another field in the section of the details',
      (root) => fieldsOf(root).push(field('extra', 'text', { maxLength: 5 })),
      'form.fields[4].section',
      'not_a_detail',
    ],
    [
      'details in 2 sections',
      (root) => {
        (root.form as { sections: JsonObject[] }).sections.push({
          id: 'more',
          title: label('More'),
        });
        fieldsOf(root).push(field('more_no', 'text', { maxLength: 5, section: 'more' }));
        Object.assign(documentsOf(root)[1] ?? {}, { details: ['more_no'] });
      },
      'documents[1].details[0]',
      'details_in_two_sections',
    ],
  ])('TC-R1-153-02 %s gives 1 error', (_name, change, path, code) => {
    expect(errorsOf(change)).toEqual([{ path, code }]);
  });

  it('TC-R1-153-03 a caption needs the 2 languages and has a limit', () => {
    expect(
      errorsOf((root) => Object.assign(documentsOf(root)[0] ?? {}, { caption: { en: 'Only' } })),
    ).toEqual([{ path: 'documents[0].caption.bn', code: 'missing_label' }]);
    expect(
      errorsOf((root) =>
        Object.assign(documentsOf(root)[0] ?? {}, { caption: label('x'.repeat(2001)) }),
      ).map((error) => error.path),
    ).toEqual(['documents[0].caption.bn', 'documents[0].caption.en']);
  });
});

describe('R1-153 a date that is not in the future', () => {
  const rules = parsed(config());
  const run = (date: string, day?: string) =>
    evaluateApplication(
      rules,
      { has_paper: true, paper_no: '1', paper_date: date, paper_by: 'SDO' },
      day,
    );

  it.each([
    ['yesterday', '2026-12-29', []],
    ['today', '2026-12-30', []],
    [
      'tomorrow',
      '2026-12-31',
      [{ path: 'values.paper_date', code: 'future_date', params: { day: '2026-12-30' } }],
    ],
  ])('TC-R1-153-04 %s', (_name, date, errors) => {
    const result = run(date, '2026-12-30');
    expect(result.fieldErrors).toEqual(errors);
    expect(Object.hasOwn(result.valuesUsed, 'paper_date')).toBe(errors.length === 0);
  });

  it('TC-R1-153-05 no day, a day that is not real, and a field without the setting', () => {
    expect(run('2030-01-01').fieldErrors).toEqual([]);
    expect(run('2030-01-01', '2026-02-30').fieldErrors).toEqual([]);
    const plain = parsed(
      config((root) => {
        Reflect.deleteProperty(fieldsOf(root)[2] ?? {}, 'notFuture');
      }),
    );
    const values = { has_paper: true, paper_no: '1', paper_date: '2030-01-01', paper_by: 'SDO' };
    expect(evaluateApplication(plain, values, '2026-12-30')).toStrictEqual(
      evaluateApplication(plain, values),
    );
  });
});

describe('R1-169 the note of a document', () => {
  const note = (value: unknown) => (root: JsonObject) => {
    Object.assign(documentsOf(root)[0] ?? {}, { note: value });
  };
  const when: JsonObject = { op: 'is_true', field: 'has_paper' };

  it('TC-R1-169-01 a note is accepted and kept', () => {
    const rules = parsed(config(note({ when, text: label('Only for some.') })));
    expect(rules.documents[0]?.note).toEqual({ when, text: label('Only for some.') });
    expect(rules.documents[1]).not.toHaveProperty('note');
  });

  it.each<[string, unknown, string, string]>([
    ['no condition', { text: label('A') }, 'documents[0].note.when', 'missing'],
    ['no Bengali text', { when, text: { en: 'A' } }, 'documents[0].note.text.bn', 'missing_label'],
    ['another key', { when, text: label('A'), more: 1 }, 'documents[0].note.more', 'unknown_key'],
    [
      'a field that is not in the form',
      { when: { op: 'is_true', field: 'not_there' }, text: label('A') },
      'documents[0].note.when.field',
      'unknown_field',
    ],
  ])('TC-R1-169-02 %s is an error', (_name, value, path, code) => {
    expect(errorsOf(note(value))).toEqual([{ path, code }]);
  });
});
