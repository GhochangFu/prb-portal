// Tests of seatMatrixView with the single OBC form (R1-89): the cells of each post are the cells of
// the form of the matrix (UR, SC, ST, OBC, EWS), as new objects.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeUtf8, loadDriveConfig, runDrive } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { seatMatrixView } from '../src/publish-entry.js';
import {
  SEAT_DRIVE,
  SM1_VIEW,
  SO1_VIEW,
  seatMatrixEdit,
  seatSingleObcEdit,
  singleObcCandidatesEdit,
} from '../src/test-support/index.js';
import { REPO_DRIVES_ROOT } from './support/trees.js';
import type { JsonObject } from './support/trees.js';

/** The path of the committed `kp_si_2023/v1.json` (the loader needs the folder name). */
const PATH = join(REPO_DRIVES_ROOT, SEAT_DRIVE, 'v1.json');

/** The bytes of the committed `kp_si_2023/v1.json` with a change. */
function bytesOf(edit: (config: JsonObject) => void): Uint8Array {
  const config = JSON.parse(readFileSync(PATH, 'utf8')) as JsonObject;
  edit(config);
  return encodeUtf8(`${JSON.stringify(config, null, 2)}\n`);
}

/** The committed candidates of `kp_si_2023` for a single-form copy (A and B become O). */
function singleObcCandidates(): Uint8Array {
  const file = JSON.parse(
    readFileSync(join(REPO_DRIVES_ROOT, SEAT_DRIVE, 'v1.candidates.json'), 'utf8'),
  ) as JsonObject;
  singleObcCandidatesEdit(file);
  return encodeUtf8(`${JSON.stringify(file, null, 2)}\n`);
}

function loaded(edit: (config: JsonObject) => void) {
  const config = loadDriveConfig(bytesOf(edit), PATH);
  if (!config.ok) {
    throw new Error('the test configuration does not load');
  }
  return config;
}

describe('TC-R1-89-21 the seat matrix view of the 2 OBC forms', () => {
  it('TC-R1-89-21 SO1 gives SO1_VIEW with the cells UR, SC, ST, OBC, EWS (Review Focus line 4)', () => {
    const config = loaded(seatSingleObcEdit);
    const view = seatMatrixView(config);
    expect(view).toStrictEqual(SO1_VIEW);
    expect(JSON.stringify(view)).toBe(JSON.stringify(SO1_VIEW));
    if (view === null) {
      throw new Error('no view');
    }
    expect(Object.keys(view)).toStrictEqual(['horizontalKinds', 'posts', 'totals']);
    for (const post of view.posts) {
      expect(Object.keys(post.cells)).toStrictEqual(['UR', 'SC', 'ST', 'OBC', 'EWS']);
    }
    expect(JSON.stringify(view)).not.toContain('OBC-');
    expect(view.posts[1]?.names).toStrictEqual({
      en: 'Lady Sub-Inspector',
      bn: 'লেডি সাব-ইন্সপেক্টর',
    });

    // The totals have 1 source: without names, cells and kinds, the view is the runner report.
    const report = runDrive({
      configPath: PATH,
      config: bytesOf(seatSingleObcEdit),
      candidates: singleObcCandidates(),
      openPoints: new Uint8Array(readFileSync(join(REPO_DRIVES_ROOT, 'open-points.json'))),
    });
    expect(report.status).toBe('passed');
    const reduced = {
      posts: view.posts.map((entry) => ({
        post: entry.post,
        total: entry.total,
        vertical: entry.vertical,
        horizontal: entry.horizontal,
        byGender: entry.byGender,
      })),
      totals: view.totals,
    };
    expect(reduced).toStrictEqual(report.seatMatrix);

    // No frozen object of the facts: a change of the view does not throw.
    const facts = config.facts;
    const cell = view.posts[0]?.cells.OBC;
    if (cell === undefined) {
      throw new Error('no OBC cell');
    }
    expect(cell).not.toBe(facts.seatMatrix?.posts[0]?.vertical.OBC);
    expect(() => {
      cell.seats = 1;
    }).not.toThrow();
    expect(facts.seatMatrix?.posts[0]?.vertical.OBC?.seats).toBe(17);
  });

  it('TC-R1-89-21 (split) SM1 still gives SM1_VIEW', () => {
    const view = seatMatrixView(loaded(seatMatrixEdit));
    expect(view).toStrictEqual(SM1_VIEW);
    expect(JSON.stringify(view)).toBe(JSON.stringify(SM1_VIEW));
  });
});
