// R1-156: the documents that 1 application can need together, for the drive check of the PDF. The
// table "Documents submitted" prints only the documents that the answers need, so the documents of 2
// options of the same list are never in 1 PDF.
import { conditionFields, evaluateCondition, type Condition, type RuleConfig } from '@prb/rules';

type DocumentConfig = RuleConfig['documents'][number];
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

/** More combinations of answers than this: all documents count together. */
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

/** The answers of the lists and the yes/no fields that the conditions name; undefined: no answer. */
function answersOf(rules: Pick<RuleConfig, 'form' | 'documents'>): Answers[] {
  const named = new Set(rules.documents.flatMap((item) => conditionFields(item.requiredIf)));
  return rules.form.fields.flatMap((field): Answers[] => {
    if (!named.has(field.id)) return [];
    if (field.type === 'yes_no') return [{ id: field.id, values: [undefined, true, false] }];
    if (field.type !== 'pick_list') return [];
    return [{ id: field.id, values: [undefined, ...field.options.map(({ code }) => code)] }];
  });
}

/**
 * Each largest set of documents that 1 application can need, in the order of the drive file. A set
 * that is a part of another set is left out. The rules on eligibility are not used, so a set can be
 * larger than that of a real application, never smaller.
 */
export function documentSetsOf(
  rules: Pick<RuleConfig, 'form' | 'documents'>,
): RuleConfig['documents'][] {
  const answers = answersOf(rules);
  if (answers.reduce((count, { values }) => count * values.length, 1) > MAX_COMBINATIONS) {
    return [rules.documents];
  }
  const closed = new Set(answers.map(({ id }) => id));
  const sets = new Map<string, Set<DocumentConfig>>();
  const visit = (index: number, values: Map<string, string | boolean>): void => {
    const answer = answers[index];
    if (answer === undefined) {
      const needed = rules.documents.filter(
        ({ requiredIf }) => requiredIf === undefined || possibleOf(requiredIf, closed, values).yes,
      );
      sets.set(JSON.stringify(needed.map(({ id }) => id)), new Set(needed));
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
  const all = [...sets.values()];
  return all
    .filter(
      (set) =>
        !all.some((other) => other.size > set.size && [...set].every((item) => other.has(item))),
    )
    .map((set) => [...set]);
}
