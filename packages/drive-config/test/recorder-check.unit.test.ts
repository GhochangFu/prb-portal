// The pure check of the worker thread of the recorder (R1-108), in the main thread.
import { canonicalText } from '@prb/drives';
import type { AreaCodes, Json } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { acceptedCandidates, changedResults } from '../src/draft/results.js';
import { startTexts } from '../src/draft/tree.js';
import { DEFAULT_MASTERS_FILE, readAreaCodes } from '../src/files.js';
import { runCheck } from '../src/recorder/check.js';
import type { CheckTask } from '../src/recorder/check.js';
import { objectOf, sourceOf } from './support/draft.js';
import type { SourceTexts } from './support/draft.js';
import { hashOf } from './support/draft-world.js';
import type { JsonObject } from './support/trees.js';

const CODE = 'new_drive';
let areaCodes: AreaCodes;

beforeAll(async () => {
  const codes = await readAreaCodes(DEFAULT_MASTERS_FILE);
  if (codes === null) {
    throw new Error('no masters file');
  }
  areaCodes = codes;
});

function taskOf(source: SourceTexts): CheckTask {
  const { config, candidates } = startTexts(source, { driveCode: CODE, version: 1 });
  const draft = { content: config, candidates, openPoints: source.openPoints };
  return { driveCode: CODE, version: 1, draft, source, areaCodes };
}

function edited(text: string, edit: (tree: JsonObject) => void): string {
  const tree = objectOf(text);
  edit(tree);
  return canonicalText(tree as Json);
}

function withConfig(task: CheckTask, edit: (tree: JsonObject) => void): CheckTask {
  return { ...task, draft: { ...task.draft, content: edited(task.draft.content, edit) } };
}

describe('runCheck', () => {
  it('TC-R1-108-92 (check) the start texts of a draft pass', async () => {
    const task = taskOf(await sourceOf('kp_cons_2024'));
    expect(runCheck(task)).toStrictEqual({
      ok: true,
      contentHash: hashOf(task.draft.content),
      rulesVersion: `${CODE}.v1`,
    });
  });

  it('TC-R1-108-75 (check) the texts are for the drive code and the version of the request', async () => {
    const task = taskOf(await sourceOf('kp_cons_2024'));
    const wrong = { ok: false, code: 'invalid_config' };
    expect(runCheck({ ...task, driveCode: 'other_drive' })).toStrictEqual(wrong);
    expect(runCheck({ ...task, version: 2 })).toStrictEqual(wrong);
  });

  it('TC-R1-108-114 (check) the compare comes first', async () => {
    const task = taskOf(await sourceOf('kp_cons_2024'));
    const outside = withConfig(task, (tree) => {
      tree.other = 1;
    });
    expect(runCheck(outside)).toStrictEqual({ ok: false, code: 'not_editable_changed' });
    const text = { ...task, draft: { ...task.draft, content: 'x' } };
    expect(runCheck(text)).toStrictEqual({ ok: false, code: 'not_editable_changed' });
  });

  it('TC-R1-108-75 (check) an area code that the master tables do not have', async () => {
    const texts = await sourceOf('kp_cons_2024', (tree) => {
      const rules = tree.rules as JsonObject;
      const form = rules.form as { sections: { id: string }[]; fields: unknown[] };
      form.fields.push({
        id: 'hill_area',
        section: form.sections[0]?.id,
        type: 'yes_no',
        required: false,
        label: { en: 'Permanent address in a hill area', bn: 'পার্বত্য এলাকা' },
      });
      const districts = [...areaCodes.districts].slice(0, 1);
      rules.profileAreas = [{ field: 'hill_area', districts, subdivisions: [] }];
    });
    // The new field changes the result of 2 candidates.
    const { content: config, ...rest } = texts;
    const input = { ...rest, driveCode: 'kp_cons_2024', version: 1, config, areaCodes };
    const ids = (changedResults({ ...input, source: texts }).changed ?? []).map(({ id }) => id);
    const accepted = acceptedCandidates({ ...input, source: texts }, ids);
    if (!accepted.ok) {
      throw new Error(accepted.code);
    }
    const task = taskOf({ ...texts, candidates: accepted.candidates });
    const none = { districts: new Set<string>(), subdivisions: new Set<string>() };
    expect(runCheck(task)).toMatchObject({ ok: true });
    expect(runCheck({ ...task, areaCodes: none })).toStrictEqual({
      ok: false,
      code: 'invalid_config',
    });
  });

  it('TC-R1-108-101 (check) an e-Sahaj amount that lost its test (R8)', async () => {
    const source = await sourceOf('kp_cons_2024');
    const task = taskOf(source);
    // The source has e-Sahaj off and no amount; the draft has it on, and its candidates have no
    // amount. `record` accepts such a file, because an absent amount is not tested.
    const off = (tree: JsonObject): void => {
      (tree.esahaj as JsonObject).enabled = false;
    };
    const noAmount = (text: string): string => {
      const root = objectOf(text);
      for (const entry of root.candidates as { expected: { fee?: JsonObject } }[]) {
        delete entry.expected.fee?.esahaj;
      }
      return JSON.stringify(root);
    };
    const lost: CheckTask = {
      ...task,
      source: {
        ...source,
        content: edited(source.content, off),
        candidates: noAmount(source.candidates),
      },
      draft: { ...task.draft, candidates: noAmount(task.draft.candidates) },
    };
    expect(runCheck(lost)).toStrictEqual({ ok: false, code: 'test_candidates_failed' });
  });

  it('TC-R1-108-144 (check) limits or params that lost their test', async () => {
    const task = taskOf(await sourceOf('kp_cons_2024'));
    for (const [list, key] of [
      ['rules', 'limits'],
      ['fieldErrors', 'params'],
    ] as const) {
      const root = objectOf(task.draft.candidates);
      const entries = root.candidates as { expected: Record<string, JsonObject[] | undefined> }[];
      const tested = entries
        .flatMap(({ expected }) => expected[list] ?? [])
        .find((item) => key in item);
      delete tested?.[key];
      const draft = { ...task.draft, candidates: JSON.stringify(root) };
      // `record` accepts such a file, because an absent key is not tested.
      expect(runCheck({ ...task, draft }), list).toStrictEqual({
        ok: false,
        code: 'test_candidates_failed',
      });
    }
  });

  it('TC-R1-108-145 (check) an accept of an error with params that the engine does not give', async () => {
    const source = await sourceOf('kp_cons_2024');
    const root = objectOf(source.candidates);
    const entries = root.candidates as { expected: Record<string, unknown> }[];
    const entry = entries.find(({ expected }) => 'fieldErrors' in expected);
    if (entry !== undefined) {
      const errors = entry.expected.fieldErrors as JsonObject[];
      const more = { path: 'other_field', code: 'too_long', params: { max: 1 } };
      entry.expected.fieldErrors = [...errors, more];
    }
    const task = taskOf({ ...source, candidates: JSON.stringify(root) });
    const { content: config, candidates, openPoints } = task.draft;
    const input = { ...task, config, candidates, openPoints };
    const ids = (changedResults(input).changed ?? []).map(({ id }) => id);
    expect(ids).toHaveLength(1);
    const accepted = acceptedCandidates(input, ids);
    if (!accepted.ok) {
      throw new Error(accepted.code);
    }
    const draft = { ...task.draft, candidates: accepted.candidates };
    expect(runCheck({ ...task, draft })).toMatchObject({ ok: true });
  });
});
