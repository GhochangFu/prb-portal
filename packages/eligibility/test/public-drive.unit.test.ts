// The public facts of a drive, its state at a time and the check of the answer (R1-97 D-1).
import { editWindowStateOf } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { publicDriveAt, publicDrivesAt, publicFactsOf } from '../src/public/drive.js';
import { parsePublicDrivesResponse } from '../src/public/response.js';
import { repoDrive, rulesOf } from './support/drives.js';
import { C3, CE, END, LAST, d4, factsOf, tEdit, testDrive } from './support/public.js';

/** The instants of TC-R1-97-03, 04 and 15. */
const INSTANTS = [
  '2024-02-29T18:30:00.999Z',
  '2024-02-29T18:30:01.000Z',
  '2024-03-29T18:29:00.000Z',
  LAST,
  END,
  C3,
  '2024-04-07T18:29:59.999Z',
  '2024-04-07T18:30:00.000Z',
  '2024-04-14T18:29:59.999Z',
  '2024-04-14T18:30:00.000Z',
];

type Json = Record<string, unknown>;

/** A JSON copy of a good answer: 1 drive with an edit window, open. */
function answer(): { now: string; drives: Json[] } {
  const drives = publicDrivesAt([factsOf(tEdit(), C3)], new Date(C3));
  return JSON.parse(JSON.stringify({ now: C3, drives })) as { now: string; drives: Json[] };
}

/** The answer with 1 changed drive. */
function changed(edit: (drive: Json) => void): unknown {
  const value = answer();
  const drive = value.drives[0];
  if (drive === undefined) throw new Error('no drive');
  edit(drive);
  return value;
}

describe('the public drive', () => {
  it('TC-R1-97-90 publicDriveAt and the parser', () => {
    const full = tEdit();
    const facts = factsOf(full);
    for (const now of INSTANTS) {
      const date = new Date(now);
      const state = editWindowStateOf(full.facts, date);
      const drive = publicDriveAt(facts, date);
      if (now === '2024-04-14T18:30:00.000Z') {
        expect(state).toBe('closed');
        expect(drive, now).toBeNull();
        continue;
      }
      expect(drive?.editWindow?.state, now).toBe(state);
      const window =
        now < '2024-03-06T18:30:01.000Z'
          ? 'upcoming'
          : now < '2024-04-05T18:30:00.000Z'
            ? 'open'
            : 'closed';
      expect(drive?.window, now).toBe(window);
    }

    // kp_cons_2024: the first second, the last millisecond and the end.
    const kp = factsOf(repoDrive('kp_cons_2024'));
    const windows = INSTANTS.slice(0, 5).map((now) => publicDriveAt(kp, new Date(now))?.window);
    expect(windows).toStrictEqual(['upcoming', 'open', 'open', 'open', undefined]);

    // The parser gives the same answer again.
    expect(parsePublicDrivesResponse(answer())).toStrictEqual(answer());
    // It drops a new key at each level.
    const more = changed((drive) => {
      drive.more = 1;
      (drive.names as Json).more = 1;
      (drive.editWindow as Json).more = 1;
    }) as Json;
    more.more = 1;
    expect(parsePublicDrivesResponse(more)).toStrictEqual(answer());
    // A missing key, a wrong window or a wrong edit state gives null.
    for (const key of Object.keys(answer().drives[0] ?? {})) {
      const value = changed((drive) => {
        Reflect.deleteProperty(drive, key);
      });
      expect(parsePublicDrivesResponse(value), key).toBeNull();
    }
    expect(parsePublicDrivesResponse({ drives: [] })).toBeNull();
    expect(parsePublicDrivesResponse(changed((drive) => (drive.window = 'soon')))).toBeNull();
    for (const state of ['closed', 'none', '']) {
      const value = changed((drive) => ((drive.editWindow as Json).state = state));
      expect(parsePublicDrivesResponse(value), state).toBeNull();
    }
    for (const value of [null, undefined, 'x', [], { now: 'x', drives: [] }]) {
      expect(parsePublicDrivesResponse(value)).toBeNull();
    }
  });

  it('TC-R1-97-90 (edit) no edit field gives no edit window, and a drive with nothing to show is left out', () => {
    // The D4 files have edit dates but no fields.
    for (const facts of d4()) expect(facts.editWindow, facts.driveCode).toBeNull();
    // A file cannot have an empty list (the loader refuses it): the facts of a file with no key have.
    const { facts: full, rules } = tEdit();
    if (full.editWindow === null) throw new Error('no edit window');
    const empty = factsOf({
      facts: { ...full, editWindow: { ...full.editWindow, fields: [] } },
      rules,
    });
    expect(empty.editWindow).toBeNull();
    expect(publicDriveAt(empty, new Date(C3))?.editWindow).toBeNull();
    // Closed, with the edit state none.
    expect(publicDriveAt(empty, new Date(CE))).toBeNull();
    // Closed, with the edit state closed.
    expect(publicDriveAt(factsOf(tEdit()), new Date('2024-04-14T18:30:00.000Z'))).toBeNull();
    const none = repoDrive('wbp_cons_2024');
    expect(
      publicFactsOf({ ...none.facts, editWindow: null }, none.rules, null).editWindow,
    ).toBeNull();
  });

  it('TC-R1-97-90 (documents) the different file rules of the documents that the drive asks for', () => {
    for (const drive of d4()) expect(drive.uploads.documents, drive.driveCode).toEqual([]);
    const label = { en: 'Mark sheet', bn: 'মার্কশিট' };
    const asks = (documents: Json[]) =>
      factsOf(testDrive('t_doc', (config) => void (rulesOf(config).documents = documents))).uploads
        .documents;
    const rule = { contentTypes: ['application/pdf'], minBytes: 102400, maxBytes: 307200 };
    expect(asks([{ id: 'x_mark_sheet', label }])).toStrictEqual([rule]);
    // The limits of a document win over those of the file; an equal rule is there 1 time.
    const own = { contentTypes: ['image/jpeg'], minKb: 10, maxKb: 100 };
    const ownRule = { contentTypes: ['image/jpeg'], minBytes: 10240, maxBytes: 102400 };
    expect(asks([{ id: 'x_caste', label, ...own }])).toStrictEqual([ownRule]);
    expect(
      asks([
        { id: 'x_mark_sheet', label },
        { id: 'x_caste', label, ...own },
        { id: 'x_degree', label },
      ]),
    ).toStrictEqual([rule, ownRule]);
    // The order of the documents does not change the list: the home page groups equal rules.
    expect(
      asks([
        { id: 'x_caste', label, ...own },
        { id: 'x_mark_sheet', label },
      ]),
    ).toStrictEqual([rule, ownRule]);
    const both = ['image/jpeg', 'application/pdf'];
    expect(
      asks([
        { id: 'x_caste', label, ...own, contentTypes: both },
        { id: 'x_degree', label, ...own, contentTypes: [...both].reverse() },
      ]),
    ).toStrictEqual([{ ...ownRule, contentTypes: ['application/pdf', 'image/jpeg'] }]);
    for (const documents of [[], [rule, ownRule]]) {
      const value = changed((drive) => {
        drive.uploads = { ...(drive.uploads as Json), documents };
      });
      expect(parsePublicDrivesResponse(value)).toStrictEqual(value);
    }
  });

  it('TC-R1-97-90 (order) open, then upcoming, then closed; then the last date, then the code', () => {
    const at = (iso: string) =>
      publicDrivesAt([factsOf(tEdit()), ...d4()].reverse(), new Date(iso)).map(
        (drive) => `${drive.window} ${drive.driveCode}`,
      );
    expect(at('2024-03-03T06:30:00.000Z')).toStrictEqual([
      'open kp_cons_2024',
      'upcoming t_edit',
      'upcoming wbp_cons_2024',
      'upcoming wbp_si_2024',
    ]);
    expect(at('2024-04-06T06:30:00.000Z')).toStrictEqual(['open wbp_si_2024', 'closed t_edit']);
  });

  it('TC-R1-97-90 (keys) a key that is not public does not go from the facts to the answer', () => {
    const { facts, rules } = tEdit();
    const extra = {
      ...facts,
      secret: 'HIDDEN',
      names: { ...facts.names, secret: 'HIDDEN' },
      uploads: { ...facts.uploads, photo: { ...facts.uploads.photo, secret: 'HIDDEN' } },
    };
    const made = publicFactsOf(extra, rules, null);
    expect(JSON.stringify(made)).not.toMatch(/HIDDEN|secret|maxEdits|fields|version"/);
    const drive = publicDriveAt({ ...made, ...{ secret: 'HIDDEN' } }, new Date(C3));
    expect(JSON.stringify(drive)).not.toMatch(/HIDDEN|secret/);
  });
});
