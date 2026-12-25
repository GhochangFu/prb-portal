import { describe, expect, it } from 'vitest';
import { parseSummaryPayload } from '../src/payload.js';
import { SummaryError } from '../src/errors.js';

function payload(): Record<string, unknown> {
  return {
    application_id: 1,
    application_no: 'A-0001',
    candidate_id: 'cand-0001',
    application_state: 'draft',
    payment_state: 'unpaid',
    current_stage: 'application',
    changed_at: '2026-12-07T04:30:00.123456+00:00',
    version: 1,
    deleted: false,
  };
}

function failure(value: unknown): unknown {
  try {
    parseSummaryPayload(value);
  } catch (e) {
    return e;
  }
  throw new Error('parseSummaryPayload did not throw');
}

describe('parseSummaryPayload', () => {
  it('TC-R1-04-71 a valid payload gives the typed object', () => {
    const result = parseSummaryPayload(payload());
    expect(result.version).toBe(1);
    expect(result.applicationId).toBe(1);
    expect(result.applicationNo).toBe('A-0001');
    expect(result.candidateId).toBe('cand-0001');
    expect(result.changedAt).toBeInstanceOf(Date);
    expect(result.changedAt.toISOString()).toBe('2026-12-07T04:30:00.123Z');
    expect(result.changedAtText).toBe('2026-12-07T04:30:00.123456+00:00');
    expect(result.deleted).toBe(false);
  });

  it('TC-R1-04-77 an empty application_no is accepted (the drive schema allows it)', () => {
    expect(parseSummaryPayload({ ...payload(), application_no: '' }).applicationNo).toBe('');
  });

  // Item plan L6: the payload of a delete.
  it('TC-R1-04-71 a payload with deleted true gives deleted true', () => {
    const result = parseSummaryPayload({ ...payload(), candidate_id: null, deleted: true });
    expect(result.deleted).toBe(true);
    expect(result.candidateId).toBeNull();
  });

  it('TC-R1-04-71 null candidate_id, application_state, payment_state, current_stage are accepted', () => {
    const result = parseSummaryPayload({
      ...payload(),
      candidate_id: null,
      application_state: null,
      payment_state: null,
      current_stage: null,
    });
    expect(result.candidateId).toBeNull();
    expect(result.applicationState).toBeNull();
    expect(result.paymentState).toBeNull();
    expect(result.currentStage).toBeNull();
  });

  const withoutVersion = payload();
  delete withoutVersion.version;
  const withoutDeleted = payload();
  delete withoutDeleted.deleted;
  it.each([
    ['no key version', withoutVersion],
    ['no key deleted', withoutDeleted],
    ['deleted as text', { ...payload(), deleted: 'false' }],
    ['deleted null', { ...payload(), deleted: null }],
    ['an extra key name', { ...payload(), name: 'Rahim Sk' }],
    ['version 0', { ...payload(), version: 0 }],
    ['version -1', { ...payload(), version: -1 }],
    ['version 1.5', { ...payload(), version: 1.5 }],
    ['version as text', { ...payload(), version: '3' }],
    ['application_id null', { ...payload(), application_id: null }],
    ['candidate_id empty', { ...payload(), candidate_id: '' }],
    ['changed_at not a date', { ...payload(), changed_at: 'not-a-date' }],
    ['an array', []],
    ['null', null],
    ['a string', 'x'],
  ])('TC-R1-04-71 a bad payload throws invalid_summary_payload: %s', (_name, value) => {
    const error = failure(value);
    expect(error).toBeInstanceOf(SummaryError);
    expect((error as SummaryError).code).toBe('invalid_summary_payload');
    const text = `${(error as SummaryError).message} ${String(error)}`;
    for (const secret of ['Rahim Sk', 'A-0001', 'cand-0001', 'not-a-date']) {
      expect(text).not.toContain(secret);
    }
  });
});

// R1-23 (owner decision 2026-12-15, item plan L13): the payload of a draft has a negative id and
// a null number.
describe('parseSummaryPayload of a draft', () => {
  function draft(): Record<string, unknown> {
    return {
      ...payload(),
      application_id: -5,
      application_no: null,
      payment_state: null,
      current_stage: null,
    };
  }

  it('TC-R1-23-47 (parser) a draft payload (negative id, null number) is accepted', () => {
    const result = parseSummaryPayload(draft());
    expect(result.applicationId).toBe(-5);
    expect(result.applicationNo).toBeNull();
    expect(result.applicationState).toBe('draft');
    const deleted = parseSummaryPayload({
      ...draft(),
      candidate_id: null,
      version: 4,
      deleted: true,
    });
    expect(deleted.applicationId).toBe(-5);
    expect(deleted.deleted).toBe(true);
  });

  it.each([
    ['a negative id with the state submitted', { ...draft(), application_state: 'submitted' }],
    ['a negative id with a null state', { ...draft(), application_state: null }],
    ['a null number with a positive id', { ...payload(), application_no: null }],
    ['application_id 0', { ...draft(), application_id: 0 }],
    ['application_id -1.5', { ...draft(), application_id: -1.5 }],
  ])('TC-R1-23-47 (parser) a bad payload throws invalid_summary_payload: %s', (_name, value) => {
    const error = failure(value);
    expect(error).toBeInstanceOf(SummaryError);
    expect((error as SummaryError).code).toBe('invalid_summary_payload');
  });
});

describe('parseSummaryPayload with the edit count (R1-84 and R1-86)', () => {
  it('TC-R1-84-05 the 9 old keys give null for the edit count and the config version', () => {
    expect(parseSummaryPayload(payload())).toMatchObject({ editCount: null, configVersion: null });
  });

  it('TC-R1-84-05 the 2 new keys give the 2 values', () => {
    expect(
      parseSummaryPayload({ ...payload(), edit_count: 0, config_version: null }),
    ).toMatchObject({ editCount: 0, configVersion: null });
    expect(parseSummaryPayload({ ...payload(), edit_count: 10, config_version: 3 })).toMatchObject({
      editCount: 10,
      configVersion: 3,
    });
  });

  it.each([
    ['edit_count only', { edit_count: 1 }],
    ['config_version only', { config_version: 1 }],
    ['edit_count -1', { edit_count: -1, config_version: 1 }],
    ['edit_count 11', { edit_count: 11, config_version: 1 }],
    ['edit_count 1.5', { edit_count: 1.5, config_version: 1 }],
    ['edit_count as text', { edit_count: '7', config_version: 1 }],
    ['edit_count null', { edit_count: null, config_version: 1 }],
    ['config_version 0', { edit_count: 1, config_version: 0 }],
    ['config_version as text', { edit_count: 1, config_version: '7' }],
  ])('TC-R1-84-05 a bad value throws invalid_summary_payload: %s', (_name, change) => {
    const error = failure({ ...payload(), ...change });
    expect(error).toBeInstanceOf(SummaryError);
    expect((error as SummaryError).message).toBe('invalid_summary_payload');
  });
});
