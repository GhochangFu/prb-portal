// The changed results of a draft and their accept (R1-108, TC-R1-108-66 to -70, -101, -103). No
// database: the area codes come from the masters file of the repository.
import { canonicalText } from '@prb/drives';
import type { AreaCodes, Json } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { acceptedCandidates, changedResults, runDraft } from '../src/draft/results.js';
import type { ChangedCandidate, CheckInput } from '../src/draft/results.js';
import { draftBasic, startTexts } from '../src/draft/tree.js';
import { DEFAULT_MASTERS_FILE, readAreaCodes } from '../src/files.js';
import { changed, feesOf, fullFee, objectOf, sourceOf } from './support/draft.js';
import type { SourceTexts } from './support/draft.js';
import type { JsonObject } from './support/trees.js';

const CODE = 'kp_cons_2027';
/** A candidate of the row `fee_full`. */
const PLAIN = 'c32-61-01-a-minus';

interface Entry extends JsonObject {
  id: string;
  note?: string;
  expected: JsonObject & { fee: JsonObject };
}

let r: SourceTexts;
let areaCodes: AreaCodes;
let d1: CheckInput;

beforeAll(async () => {
  r = await sourceOf('kp_cons_2024');
  const codes = await readAreaCodes(DEFAULT_MASTERS_FILE);
  if (codes === null) {
    throw new Error('no masters file');
  }
  areaCodes = codes;
  d1 = draftOf(r);
});

/** The start of the draft D1 from a source. */
function draftOf(source: SourceTexts): CheckInput {
  const target = { driveCode: CODE, version: 1 };
  return {
    ...target,
    ...startTexts(source, target),
    openPoints: source.openPoints,
    areaCodes,
    source,
  };
}

const entriesOf = (text: string) => objectOf(text).candidates as Entry[];
const idsOf = (list: readonly { id: string }[]) => list.map(({ id }) => id);

function entryOf(text: string, id: string): Entry {
  const entry = entriesOf(text).find((candidate) => candidate.id === id);
  if (entry === undefined) {
    throw new Error(`no candidate ${id}`);
  }
  return entry;
}

/** The candidate text after an edit of 1 entry. */
function editedEntry(text: string, id: string, edit: (entry: Entry) => void): string {
  const root = objectOf(text);
  const entry = (root.candidates as Entry[]).find((candidate) => candidate.id === id);
  if (entry === undefined) {
    throw new Error(`no candidate ${id}`);
  }
  edit(entry);
  return JSON.stringify(root);
}

function editedConfig(text: string, edit: (tree: JsonObject) => void): string {
  const tree = objectOf(text);
  edit(tree);
  return canonicalText(tree as Json);
}

function changesOf(input: CheckInput): ChangedCandidate[] {
  const { changed: list } = changedResults(input);
  if (list === null) {
    throw new Error('no list');
  }
  return list;
}

function accept(input: CheckInput, ids: readonly string[]): CheckInput {
  const result = acceptedCandidates(input, ids);
  if (!result.ok) {
    throw new Error(result.code);
  }
  return { ...input, candidates: result.candidates };
}

const acceptAll = (input: CheckInput) => accept(input, idsOf(changesOf(input)));

function withEsahaj(input: CheckInput, enabled: boolean, chargePaise: number): CheckInput {
  const change = { ...feesOf(draftBasic(input.config)), esahaj: { enabled, chargePaise } };
  return { ...input, config: changed(input.config, change, input.source) };
}

const withFee = (paise: number): CheckInput => ({
  ...d1,
  config: changed(d1.config, fullFee(draftBasic(d1.config), paise), r),
});

describe('the changed results of a draft', () => {
  it('TC-R1-108-66 (pure) exactly the 150 candidates of the new fee, in the order of the file', () => {
    expect(changedResults(d1)).toStrictEqual({ changed: [], total: 195, gaps: 0 });
    const d2 = withFee(16000);
    const result = changedResults(d2);
    expect(result).toMatchObject({ total: 195, gaps: 0 });
    const list = changesOf(d2);
    const full = entriesOf(d1.candidates).filter(
      (entry) => entry.expected.fee.rowId === 'fee_full',
    );
    expect(full).toHaveLength(150);
    expect(list).toStrictEqual(
      full.map((entry) => ({
        id: entry.id,
        note: entry.note ?? '',
        changes: [
          { path: 'fee.esahaj', old: 19300, new: 20300 },
          { path: 'fee.online', old: 17000, new: 18000 },
        ],
      })),
    );
    expect(list.some(({ note }) => note !== '')).toBe(true);
  });

  it('TC-R1-108-68 (pure) accept 149, then the last one: only the changed keys are new', () => {
    const d2 = withFee(16000);
    const ids = idsOf(changesOf(d2));
    const last = ids[149] ?? '';
    const partial = acceptedCandidates(d2, ids.slice(0, 149));
    expect(partial).toMatchObject({ ok: true, accepted: changesOf(d2).slice(0, 149) });
    const d3 = accept(d2, ids.slice(0, 149));
    expect(idsOf(changesOf(d3))).toStrictEqual([last]);
    const d4 = accept(d3, [last]);
    expect(changedResults(d4)).toStrictEqual({ changed: [], total: 195, gaps: 0 });
    expect(runDraft(d4)).toMatchObject({ ok: true, report: { status: 'passed' } });

    const want = objectOf(d1.candidates);
    for (const entry of want.candidates as Entry[]) {
      if (ids.includes(entry.id)) {
        entry.expected.fee.online = 18000;
        entry.expected.fee.esahaj = 20300;
      }
    }
    // The text, thus also the key order and the format of the file.
    expect(d4.candidates).toBe(`${JSON.stringify(want, null, 2)}\n`);
  });

  it('TC-R1-108-101 (pure) an e-Sahaj amount that an accept removed comes back as a change', () => {
    const off = withEsahaj(d1, false, 2300);
    const list = changesOf(off);
    expect(list).toHaveLength(193);
    expect(list.every(({ changes }) => changes.length === 1)).toBe(true);
    expect(list.find(({ id }) => id === PLAIN)?.changes).toStrictEqual([
      { path: 'fee.esahaj', old: 19300, new: null },
    ]);
    const accepted = acceptAll(off);
    expect(changesOf(accepted)).toStrictEqual([]);
    for (const { expected } of entriesOf(accepted.candidates)) {
      expect(Object.hasOwn(expected.fee, 'esahaj')).toBe(false);
    }

    const on = withEsahaj(accepted, true, 3000);
    const back = changesOf(on);
    expect(idsOf(back)).toStrictEqual(idsOf(list));
    for (const { id, changes } of back) {
      const { esahaj, online } = entryOf(r.candidates, id).expected.fee;
      expect(changes).toStrictEqual([
        { path: 'fee.esahaj', old: esahaj, new: (online as number) + 3000 },
      ]);
    }
    // The runner alone does not see it.
    expect(runDraft(on)).toMatchObject({ ok: true, report: { status: 'passed' } });
    const again = acceptAll(on);
    expect(changesOf(again)).toStrictEqual([]);
    expect(entryOf(again.candidates, PLAIN).expected.fee.esahaj).toBe(20000);
  });

  it('TC-R1-108-101 (pure) a source with e-Sahaj off: not tested before', () => {
    const off = acceptAll(withEsahaj(d1, false, 2300));
    const source = { ...r, content: off.config, candidates: off.candidates };
    const on = withEsahaj({ ...off, source }, true, 3000);
    const list = changesOf(on);
    expect(list).toHaveLength(193);
    expect(list.find(({ id }) => id === PLAIN)?.changes).toStrictEqual([
      { path: 'fee.esahaj', old: null, new: 20000 },
    ]);
    expect(changesOf(acceptAll(on))).toStrictEqual([]);
  });

  it('TC-R1-108-101 (pure) a source that tests no e-Sahaj amount by choice gives no change', () => {
    const candidates = editedEntry(r.candidates, PLAIN, (entry) => {
      delete entry.expected.fee.esahaj;
    });
    expect(changesOf(draftOf({ ...r, candidates }))).toStrictEqual([]);
  });

  it('TC-R1-108-101 (pure) amounts that replaced a fee code in the time with e-Sahaj off', () => {
    // The source file expects a code by mistake: the accept writes the amounts with no e-Sahaj.
    const candidates = editedEntry(r.candidates, PLAIN, (entry) => {
      entry.expected.fee = { code: 'no_fee_rule', params: {} };
    });
    const off = acceptAll(withEsahaj(draftOf({ ...r, candidates }), false, 2300));
    expect(entryOf(off.candidates, PLAIN).expected.fee).toStrictEqual({
      rowId: 'fee_full',
      online: 17000,
    });
    const on = withEsahaj(off, true, 2300);
    expect(changesOf(on).find(({ id }) => id === PLAIN)?.changes).toStrictEqual([
      { path: 'fee.esahaj', old: null, new: 19300 },
    ]);
  });

  it('TC-R1-108-70 (pure) a gap, a loader error and a file error have no list', () => {
    const gap = {
      ...d1,
      config: editedConfig(d1.config, (tree) => {
        const { fee } = tree.rules as { fee: { rows: { when: { values: string[] } }[] } };
        for (const { when } of fee.rows) {
          when.values = when.values.filter((code) => code !== 'O');
        }
      }),
    };
    const gaps = changedResults(gap);
    expect(gaps).toMatchObject({ changed: null, total: 195 });
    expect(gaps.gaps).toBeGreaterThan(0);

    const loader = {
      ...d1,
      config: editedConfig(d1.config, (tree) => {
        tree.advertisementNo = '';
      }),
    };
    const file = { ...d1, candidates: r.candidates };
    for (const input of [loader, file]) {
      expect(changedResults(input)).toStrictEqual({ changed: null, total: 0, gaps: 0 });
    }
    expect(runDraft(loader)).toMatchObject({ ok: false, errors: [{ path: 'advertisementNo' }] });
    for (const input of [gap, loader, file]) {
      expect(acceptedCandidates(input, [PLAIN])).toStrictEqual({
        ok: false,
        code: 'config_draft_not_acceptable',
      });
    }
  });

  it('TC-R1-108-103 (pure) an ID that is not in the list, an empty list, an ID 2 times', () => {
    const d2 = withFee(16000);
    const ids = idsOf(changesOf(d2));
    const [first = ''] = ids;
    const same = entriesOf(d1.candidates).find(({ id }) => !ids.includes(id))?.id ?? '';
    for (const list of [['no-such-id'], [same], [first, same], [first, 'x'], [], [first, first]]) {
      expect(acceptedCandidates(d2, list)).toStrictEqual({
        ok: false,
        code: 'config_draft_result_unknown',
      });
    }
  });

  it('a new date changes the age, the limits and the rules: the accepted file passes', () => {
    const basic = draftBasic(d1.config);
    const config = changed(
      d1.config,
      {
        part: 'dates',
        opensAt: basic.opensAt,
        closesAt: basic.closesAt,
        ageReferenceDate: '2027-01-01',
      },
      r,
    );
    const input = { ...d1, config };
    const list = changesOf(input);
    expect(list).toHaveLength(146);
    expect(list.flatMap(({ changes }) => changes.map(({ path }) => path))).toEqual(
      expect.arrayContaining(['ageResult', 'limits', 'overall', 'rules']),
    );
    expect(changesOf(acceptAll(input))).toStrictEqual([]);
  });

  /** D1 with another expected result of 1 candidate: its change, and the entry after the accept. */
  function wrongExpected(id: string, edit: (entry: Entry) => void, source = r) {
    const input = { ...d1, source, candidates: editedEntry(d1.candidates, id, edit) };
    const [change, ...others] = changesOf(input);
    expect(others).toStrictEqual([]);
    expect(change?.id).toBe(id);
    const accepted = acceptAll(input);
    expect(changesOf(accepted)).toStrictEqual([]);
    return { changes: change?.changes, expected: entryOf(accepted.candidates, id).expected };
  }

  it('the rules: limits only for an entry whose expected entry has them', () => {
    const entry = entriesOf(d1.candidates).find(({ expected }) => {
      const rules = expected.rules as JsonObject[] | undefined;
      return rules?.some((rule) => 'limits' in rule) && rules.some((rule) => !('limits' in rule));
    });
    const before = entry?.expected.rules as JsonObject[];
    const { changes, expected } = wrongExpected(entry?.id ?? '', (target) => {
      for (const rule of target.expected.rules as JsonObject[]) {
        rule.outcome = 'unknown';
      }
    });
    expect(changes?.map(({ path }) => path)).toStrictEqual(['rules']);
    expect(changes?.[0]?.new).toStrictEqual(before);
    expect(expected.rules).toStrictEqual(before);

    // An entry that the draft does not have, but the source has: with the limits of the source.
    const empty = (target: Entry): void => {
      target.expected.rules = [];
    };
    expect(wrongExpected(entry?.id ?? '', empty).expected.rules).toStrictEqual(before);

    // An entry that the 2 expected lists do not have gets no limits.
    const source = { ...r, candidates: editedEntry(r.candidates, entry?.id ?? '', empty) };
    const shorter = wrongExpected(entry?.id ?? '', empty, source);
    expect(shorter.expected.rules).toStrictEqual(
      before.map(({ ruleId, outcome }) => ({ ruleId, outcome })),
    );
  });

  it('the field errors: params only for an entry whose expected entry has them', () => {
    const errorsOf = (candidate: Entry) => (candidate.expected.fieldErrors ?? []) as JsonObject[];
    const entries = entriesOf(d1.candidates);
    const withParams = entries.find((item) => errorsOf(item).some((error) => 'params' in error));
    const without = entries.find(
      (item) => errorsOf(item).length > 0 && errorsOf(item).every((error) => !('params' in error)),
    );
    for (const entry of [withParams, without]) {
      const { changes, expected } = wrongExpected(entry?.id ?? '', (target) => {
        for (const error of errorsOf(target)) {
          error.code = 'other_code';
        }
      });
      expect(changes?.map(({ path }) => path)).toStrictEqual(['fieldErrors']);
      expect(expected.fieldErrors).toStrictEqual(entry?.expected.fieldErrors);
    }
    const empty = (target: Entry): void => {
      target.expected.fieldErrors = [];
    };
    const id = withParams?.id ?? '';
    expect(wrongExpected(id, empty).expected.fieldErrors).toStrictEqual(
      withParams?.expected.fieldErrors,
    );
    const source = { ...r, candidates: editedEntry(r.candidates, id, empty) };
    const none = wrongExpected(id, empty, source);
    expect((none.expected.fieldErrors as JsonObject[]).some((error) => 'params' in error)).toBe(
      false,
    );
  });

  /** The entry with no optional key in the list, for the first keys of `only`, or for all. */
  function without(list: 'rules' | 'fieldErrors', only?: (entry: JsonObject) => boolean) {
    return (entry: Entry): void => {
      for (const item of (entry.expected[list] ?? []) as JsonObject[]) {
        if (only?.(item) !== false) {
          delete item.limits;
          delete item.params;
        }
      }
    };
  }

  it('TC-R1-108-144 (pure) each lost limit and each lost params is an open change', () => {
    for (const [list, key] of [
      ['rules', 'limits'],
      ['fieldErrors', 'params'],
    ] as const) {
      const tested = entriesOf(d1.candidates).filter((entry) =>
        ((entry.expected[list] ?? []) as JsonObject[]).some((item) => key in item),
      );
      expect(tested.length, list).toBeGreaterThan(0);
      let candidates = d1.candidates;
      for (const { id } of tested) {
        candidates = editedEntry(candidates, id, without(list));
      }
      const input = { ...d1, candidates };
      // The runner alone does not see it.
      expect(runDraft(input)).toMatchObject({ ok: true, report: { status: 'passed' } });
      expect(changesOf(input)).toStrictEqual(
        tested.map((entry) => ({
          id: entry.id,
          note: entry.note ?? '',
          changes: [
            {
              path: list,
              old: entryOf(candidates, entry.id).expected[list],
              new: entry.expected[list],
            },
          ],
        })),
      );
      const accepted = acceptAll(input);
      expect(changesOf(accepted)).toStrictEqual([]);
      expect(objectOf(accepted.candidates)).toStrictEqual(objectOf(d1.candidates));
    }
  });

  it('TC-R1-108-144 (pure, 1 entry) 1 lost key of a list, next to another change', () => {
    const entry = entriesOf(d1.candidates).find(
      ({ expected }) =>
        ((expected.rules ?? []) as JsonObject[]).filter((rule) => 'limits' in rule).length > 1,
    );
    const rules = entry?.expected.rules as JsonObject[];
    const last = rules.filter((rule) => 'limits' in rule).at(-1)?.ruleId;
    const { changes, expected } = wrongExpected(entry?.id ?? '', (target) => {
      without('rules', (rule) => rule.ruleId === last)(target);
      target.expected.fee.online = 1;
    });
    expect(changes?.map(({ path }) => path)).toStrictEqual(['fee.online', 'rules']);
    expect(expected).toStrictEqual(entry?.expected);
  });

  it('TC-R1-108-145 (pure) a key that the source does not test, or that the engine does not give', () => {
    const withParams = entriesOf(d1.candidates).find(({ expected }) =>
      ((expected.fieldErrors ?? []) as JsonObject[]).some((error) => 'params' in error),
    );
    const id = withParams?.id ?? '';
    // The source tests no params of this candidate by choice.
    const edit = without('fieldErrors');
    const source = { ...r, candidates: editedEntry(r.candidates, id, edit) };
    expect(changesOf(draftOf(source))).toStrictEqual([]);

    // The source expects an error with params that the engine does not give now: the accept writes
    // the list of the engine, and nothing is lost.
    const more = { path: 'other_field', code: 'too_long', params: { max: 1 } };
    const wrong = {
      ...r,
      candidates: editedEntry(r.candidates, id, (entry) => {
        entry.expected.fieldErrors = [...(entry.expected.fieldErrors as JsonObject[]), more];
      }),
    };
    const accepted = acceptAll(draftOf(wrong));
    expect(entryOf(accepted.candidates, id).expected.fieldErrors).toStrictEqual(
      withParams?.expected.fieldErrors,
    );
    expect(changesOf(accepted)).toStrictEqual([]);
  });

  it('the fee: from a code to amounts and back', () => {
    const amounts = wrongExpected(PLAIN, (entry) => {
      entry.expected.fee = { code: 'no_fee_rule' };
    });
    const fee = { rowId: 'fee_full', online: 17000, esahaj: 19300 };
    expect(amounts.changes).toStrictEqual([
      { path: 'fee', old: { code: 'no_fee_rule' }, new: fee },
    ]);
    expect(amounts.expected.fee).toStrictEqual(fee);

    const coded = entriesOf(d1.candidates).find(({ expected }) => 'code' in expected.fee);
    const code = wrongExpected(coded?.id ?? '', (entry) => {
      entry.expected.fee = { ...fee };
    });
    expect(code.changes).toStrictEqual([{ path: 'fee', old: fee, new: coded?.expected.fee }]);
    expect(code.expected.fee).toStrictEqual(coded?.expected.fee);
  });

  it('TC-R1-108-131 (pure) a text above the limit is returned: the store refuses it', () => {
    const limit = 8_388_608;
    // The amount gets 1 digit more: 99 999 to 100 000 and above.
    const wide = withFee(97999);
    const base = acceptAll(wide);
    const longer = {
      ...base,
      config: changed(base.config, fullFee(draftBasic(base.config), 98000), r),
    };
    // A long input value that the form does not have fills the file.
    const root = objectOf(longer.candidates);
    const size = () => Buffer.byteLength(`${JSON.stringify(root, null, 2)}\n`);
    const values = (root.candidates as { values: JsonObject }[])[0]?.values ?? {};
    values.long_text = '';
    values.long_text = 'x'.repeat(limit - 1 - size());
    expect(size()).toBe(limit - 1);
    const input = { ...longer, candidates: `${JSON.stringify(root, null, 2)}\n` };
    const list = changesOf(input);
    const result = acceptedCandidates(input, idsOf(list));
    expect(result.ok && Buffer.byteLength(result.candidates)).toBeGreaterThan(limit);
  });
});
