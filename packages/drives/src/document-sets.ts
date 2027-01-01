// R1-156: the documents that 1 application can need together, for the drive check of the PDF. The
// table "Documents submitted" prints only the documents that the answers need, so the documents of 2
// options of the same list are never in 1 PDF.
import { conditionFields, evaluateCondition, type Condition, type RuleConfig } from '@prb/rules';
import type { PdfLineFacts } from './types.js';

type FormField = RuleConfig['form']['fields'][number];
type Values = ReadonlyMap<string, string | boolean>;
interface Answers {
  id: string;
  values: (string | boolean | undefined)[];
}
/** The results that a condition can have. */
interface Possible {
  yes: boolean;
  no: boolean;
}

/** More combinations of answers than this: all documents and all lines count together. */
const MAX_COMBINATIONS = 20_000;

/**
 * The results that the condition can have for the values. A field that is not in `closed` (a date, a
 * number, a text, an area) can have each value. A closed field with no value: its conditions are
 * false. Below a `not` the engine gives unknown there, so this counts 1 document too many, never too
 * few.
 */
function possibleOf(condition: Condition, closed: ReadonlySet<string>, values: Values): Possible {
  switch (condition.op) {
    case 'all': {
      const parts = condition.of.map((child) => possibleOf(child, closed, values));
      return { yes: parts.every((part) => part.yes), no: parts.some((part) => part.no) };
    }
    case 'any': {
      const parts = condition.of.map((child) => possibleOf(child, closed, values));
      return { yes: parts.some((part) => part.yes), no: parts.every((part) => part.no) };
    }
    case 'not': {
      const { yes, no } = possibleOf(condition.of, closed, values);
      return { yes: no, no: yes };
    }
    default: {
      if (!closed.has(condition.field)) return { yes: true, no: true };
      const yes = evaluateCondition(condition, values) === true;
      return { yes, no: !yes };
    }
  }
}

/** The conditions on 1 field that are in the condition. */
function leavesOf(condition: Condition): Condition[] {
  if (condition.op === 'all' || condition.op === 'any') return condition.of.flatMap(leavesOf);
  return condition.op === 'not' ? leavesOf(condition.of) : [condition];
}

/**
 * The answers of the lists and the yes/no fields that the conditions name; undefined: no answer.
 * R1-166: answers that give the same result for each condition on the field count 1 time (for
 * example "male" and "female" when a document is only for "transgender").
 */
function answersOf(fields: readonly FormField[], conditions: readonly Condition[]): Answers[] {
  const leaves = conditions.flatMap(leavesOf);
  return fields.flatMap(({ id, ...field }): Answers[] => {
    const named = leaves.filter((leaf) => conditionFields(leaf).includes(id));
    if (named.length === 0) return [];
    let values: Answers['values'];
    if (field.type === 'yes_no') values = [undefined, true, false];
    else if (field.type === 'pick_list') {
      values = [undefined, ...field.options.map(({ code }) => code)];
    } else return [];
    const different = new Map<string, Answers['values'][number]>();
    for (const value of values) {
      const answer: Values = new Map(value === undefined ? [] : [[id, value]]);
      const results = named.map((leaf) => evaluateCondition(leaf, answer) === true).join();
      if (!different.has(results)) different.set(results, value);
    }
    return [{ id, values: [...different.values()] }];
  });
}

/** The documents and the lines of the PDF that 1 application can have together. */
export interface ApplicationParts {
  documents: RuleConfig['documents'];
  lines: readonly PdfLineFacts[];
}

/**
 * Each largest set of documents and lines that 1 application can have, in the order of the drive
 * file. A set that is a part of another set is left out. A line with the rule `omit` prints only when
 * its field shows (R1-166); each other line always prints. The rules on eligibility are not used, so
 * a set can be larger than that of a real application, never smaller.
 */
export function applicationPartsOf(
  rules: Pick<RuleConfig, 'form' | 'documents'>,
  lines: readonly PdfLineFacts[] = [],
): ApplicationParts[] {
  const showIf = new Map(rules.form.fields.map((field) => [field.id, field.showIf]));
  const needs: (Condition | undefined)[] = [
    ...rules.documents.map(({ requiredIf }) => requiredIf),
    ...lines.map(({ field, hidden }) => (hidden === 'omit' ? showIf.get(field) : undefined)),
  ];
  const answers = answersOf(
    rules.form.fields,
    needs.flatMap((need) => need ?? []),
  );
  if (answers.reduce((count, { values }) => count * values.length, 1) > MAX_COMBINATIONS) {
    return [{ documents: rules.documents, lines }];
  }
  const closed = new Set(answers.map(({ id }) => id));
  const sets = new Map<string, ReadonlySet<number>>();
  const visit = (index: number, values: Map<string, string | boolean>): void => {
    const answer = answers[index];
    if (answer === undefined) {
      const items = needs.flatMap((need, item) =>
        need === undefined || possibleOf(need, closed, values).yes ? [item] : [],
      );
      sets.set(items.join(), new Set(items));
      return;
    }
    for (const value of answer.values) {
      if (value === undefined) values.delete(answer.id);
      else values.set(answer.id, value);
      visit(index + 1, values);
    }
    values.delete(answer.id);
  };
  visit(0, new Map());
  const largest: ReadonlySet<number>[] = [];
  for (const set of [...sets.values()].sort((a, b) => b.size - a.size)) {
    if (!largest.some((other) => [...set].every((item) => other.has(item)))) largest.push(set);
  }
  return largest.map((set) => ({
    documents: rules.documents.filter((_, index) => set.has(index)),
    lines: lines.filter((_, index) => set.has(rules.documents.length + index)),
  }));
}

/** Each largest set of documents that 1 application can need. */
export function documentSetsOf(
  rules: Pick<RuleConfig, 'form' | 'documents'>,
): RuleConfig['documents'][] {
  return applicationPartsOf(rules).map(({ documents }) => documents);
}
