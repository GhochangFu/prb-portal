// R1-23: 1 entry of the answer of GET /candidate/v1/applications from 1 summary row and the facts
// of the published drive configuration (planner decision P6). The time comes from the input only.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import { loadDriveConfigText, type DriveFacts } from '@prb/drives';
import { windowOf } from '@prb/eligibility';
import type { CandidateApplicationRow } from '@prb/summary';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applicationItemOf } from '../src/applications/application-item.js';

const T1 = '2024-03-10T06:30:00.000Z';
const LAST = '2024-04-05T18:29:59.999Z';
const AFTER = '2024-04-05T18:30:00.000Z';
const CODE = 'wbp_cons_2024';
// The PDF route of the drive (R1-17, item gate run 3 G2): the href of the action download.
const PDF = `/candidate/v1/drives/${CODE}/application/pdf`;

async function factsOf(code: string): Promise<DriveFacts> {
  const text = await readFile(join(DEFAULT_DRIVES_ROOT, code, 'v1.json'), 'utf8');
  const loaded = loadDriveConfigText(text);
  if (!loaded.ok) throw new Error(`no facts for ${code}`);
  return loaded.facts;
}

const DRAFT: CandidateApplicationRow = {
  driveCode: CODE,
  applicationNo: 'X',
  applicationState: 'draft',
  paymentState: null,
  changedAt: new Date(T1),
  editCount: null,
  configVersion: null,
};

const SUBMITTED: CandidateApplicationRow = {
  driveCode: CODE,
  applicationNo: 'WC000001',
  applicationState: 'submitted',
  paymentState: 'not_required',
  changedAt: new Date(T1),
  editCount: 0,
  configVersion: 1,
};

afterEach(() => {
  vi.useRealTimers();
});

describe('applicationItemOf', () => {
  it('TC-R1-23-07 the last moment of the window', async () => {
    const facts = await factsOf(CODE);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    expect(windowOf(facts, new Date(LAST))).toBe('open');
    expect(applicationItemOf(DRAFT, facts, facts, new Date(LAST)).nextAction).toStrictEqual({
      kind: 'continue',
      href: `/drives/${CODE}/apply`,
    });
    expect(windowOf(facts, new Date(AFTER))).toBe('closed');
    expect(applicationItemOf(DRAFT, facts, facts, new Date(AFTER)).nextAction).toStrictEqual({
      kind: 'none',
    });
  });

  it('R1-23 P6 the entry of a row', async () => {
    const facts = await factsOf(CODE);
    const now = new Date(LAST);
    expect(applicationItemOf(SUBMITTED, facts, facts, now)).toStrictEqual({
      driveCode: CODE,
      names: { en: facts.names.en, bn: facts.names.bn },
      applicationNo: 'WC000001',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: '2024-03-10T06:30:00.000Z',
      nextAction: { kind: 'download', href: PDF },
    });
    // A draft has no application number.
    expect(applicationItemOf(DRAFT, facts, facts, now).applicationNo).toBeNull();
    // No readable configuration: the drive code is the name and the window is closed.
    const none = applicationItemOf(DRAFT, undefined, undefined, now);
    expect(none.names).toStrictEqual({ en: CODE, bn: CODE });
    expect(none.nextAction).toStrictEqual({ kind: 'none' });
    expect(applicationItemOf(SUBMITTED, undefined, undefined, now).nextAction).toStrictEqual({
      kind: 'download',
      href: PDF,
    });
    // An unknown state keeps its application number.
    const held = applicationItemOf({ ...SUBMITTED, applicationState: 'held' }, facts, facts, now);
    expect(held.applicationNo).toBe('WC000001');
    expect(held.nextAction).toStrictEqual({ kind: 'none' });
  });
});

// R1-22 (item plan P21): the edit link of a complete application while the edit window is open. The
// window is that of the application's own version (R1-86), and an edit must be left (R1-84).
describe('applicationItemOf and the edit window (R1-22)', () => {
  const E_BEFORE = '2024-04-07T23:59:59.999+05:30';
  const E_MID = '2024-04-10T06:30:00.000Z';
  const E_AFTER = '2024-04-15T00:00:00.000+05:30';
  const EDIT = `/drives/${CODE}/apply?section=edit`;

  async function editFacts(fields: readonly string[] | undefined): Promise<DriveFacts> {
    const text = await readFile(join(DEFAULT_DRIVES_ROOT, CODE, 'v1.json'), 'utf8');
    const config = JSON.parse(text) as Record<string, unknown>;
    const window = config.editWindow as Record<string, unknown>;
    // A listed category needs its pairs (deny by default).
    const pairs = { categoryChanges: [{ from: 'G', to: ['O'] }] };
    config.editWindow = fields === undefined ? window : { ...window, fields, ...pairs };
    const loaded = loadDriveConfigText(JSON.stringify(config));
    if (!loaded.ok) throw new Error('the edit facts do not load');
    return loaded.facts;
  }

  it('R1-22 P21 a the edit link only in the open edit window of a version with edit fields', async () => {
    const facts = await editFacts(['category', 'class_x_year']);
    expect(applicationItemOf(SUBMITTED, facts, facts, new Date(E_MID)).nextAction).toStrictEqual({
      kind: 'download',
      href: PDF,
      edit: EDIT,
    });
    for (const at of [E_BEFORE, E_AFTER]) {
      expect(applicationItemOf(SUBMITTED, facts, facts, new Date(at)).nextAction).toStrictEqual({
        kind: 'download',
        href: PDF,
      });
    }
    // No editWindow, or no fields (the 2024 drive files): no edit link.
    const noFields = await editFacts(undefined);
    expect(noFields.editWindow?.fields).toEqual([]);
    const noWindow: DriveFacts = { ...facts, editWindow: null };
    for (const other of [noFields, noWindow]) {
      expect(applicationItemOf(SUBMITTED, other, other, new Date(E_MID)).nextAction).toStrictEqual({
        kind: 'download',
        href: PDF,
      });
    }
    // A draft and a held application get no edit link.
    expect(applicationItemOf(DRAFT, facts, facts, new Date(E_MID)).nextAction).toStrictEqual({
      kind: 'none',
    });
    expect(
      applicationItemOf({ ...SUBMITTED, applicationState: 'held' }, facts, facts, new Date(E_MID))
        .nextAction,
    ).toStrictEqual({ kind: 'none' });
  });

  // A version of the drive with an open window of `maxEdits` edits, closed at `closesAt`.
  async function windowFacts(maxEdits: number, closesAt?: string): Promise<DriveFacts> {
    const facts = await editFacts(['category', 'class_x_year']);
    const window = facts.editWindow;
    if (window === null) throw new Error('no edit window');
    return {
      ...facts,
      editWindow: {
        ...window,
        maxEdits,
        ...(closesAt === undefined ? {} : { closesAt, closesAtInstant: closesAt }),
      },
    };
  }

  function hasEditLink(row: CandidateApplicationRow, own: DriveFacts | undefined): boolean {
    const { nextAction } = applicationItemOf(row, own, own, new Date(E_MID));
    expect(nextAction).toMatchObject({ kind: 'download', href: PDF });
    return 'edit' in nextAction;
  }

  it('TC-R1-84-11 the edit link shows only while an edit is left', async () => {
    for (const [maxEdits, editCount, expected] of [
      [1, 0, true],
      [1, 1, false],
      [2, 0, true],
      [2, 1, true],
      [2, 2, false],
      [1, 2, false],
      [2, null, false],
    ] as const) {
      expect(
        hasEditLink({ ...SUBMITTED, editCount }, await windowFacts(maxEdits)),
        `${String(maxEdits)} edits, ${String(editCount)} used`,
      ).toBe(expected);
    }
  });

  it('TC-R1-86-01 the edit link comes from the own version, the names and the draft window from the published one', async () => {
    const open = await windowFacts(1);
    const closed = await windowFacts(1, '2024-04-09T23:59:59+05:30');
    const none: DriveFacts = { ...open, editWindow: null };
    const at = new Date(E_MID);
    const edit = { kind: 'download', href: PDF, edit: EDIT };
    const plain = { kind: 'download', href: PDF };
    expect(applicationItemOf(SUBMITTED, closed, open, at).nextAction).toStrictEqual(edit);
    expect(applicationItemOf(SUBMITTED, none, open, at).nextAction).toStrictEqual(edit);
    expect(applicationItemOf(SUBMITTED, open, closed, at).nextAction).toStrictEqual(plain);
    expect(applicationItemOf(SUBMITTED, open, none, at).nextAction).toStrictEqual(plain);
    // An own version that is not readable, or not known: no edit link.
    expect(applicationItemOf(SUBMITTED, open, undefined, at).nextAction).toStrictEqual(plain);
    const other: DriveFacts = {
      ...open,
      names: { en: 'Other', bn: 'অন্য' },
      closesAtInstant: '2024-01-01T00:00:00.000Z',
    };
    expect(applicationItemOf(SUBMITTED, open, other, at).names.en).toBe(open.names.en);
    expect(applicationItemOf(DRAFT, open, other, new Date(LAST)).nextAction).toStrictEqual({
      kind: 'continue',
      href: `/drives/${CODE}/apply`,
    });
  });

  it('TC-R1-86-04 no published version that is readable: no edit link', async () => {
    const own = await windowFacts(1);
    const { nextAction } = applicationItemOf(SUBMITTED, undefined, own, new Date(E_MID));
    expect(nextAction).toStrictEqual({ kind: 'download', href: PDF });
  });
});
