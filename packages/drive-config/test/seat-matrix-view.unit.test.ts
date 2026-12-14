// Tests of seatMatrixView (R1-11, lead answer Q4): the seat matrix of a loaded configuration with
// the totals of the runner, the names of the posts and the 6 cells of each post, as new objects.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeUtf8, loadDriveConfig, runDrive } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { seatMatrixView } from '../src/publish-entry.js';
import { SEAT_DRIVE, SM1_VIEW, postsOnlyEdit, seatMatrixEdit } from '../src/test-support/index.js';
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

function loaded(edit: (config: JsonObject) => void) {
  const config = loadDriveConfig(bytesOf(edit), PATH);
  if (!config.ok) {
    throw new Error('the test configuration does not load');
  }
  return config;
}

describe('the seat matrix view of a configuration', () => {
  it('TC-R1-11-31 SM1 gives SM1_VIEW, the totals of the runner, and new objects', () => {
    const config = loaded(seatMatrixEdit);
    const view = seatMatrixView(config);
    expect(view).toStrictEqual(SM1_VIEW);
    // The key order of the view is the key order of SM1_VIEW.
    expect(JSON.stringify(view)).toBe(JSON.stringify(SM1_VIEW));
    if (view === null) {
      throw new Error('no view');
    }

    // The totals have 1 source: without names, cells and kinds, the view is the runner report.
    const report = runDrive({
      configPath: PATH,
      config: bytesOf(seatMatrixEdit),
      candidates: new Uint8Array(
        readFileSync(join(REPO_DRIVES_ROOT, SEAT_DRIVE, 'v1.candidates.json')),
      ),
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
    expect(view.posts[0]?.names).not.toBe(facts.posts?.[0]?.names);
    expect(view.horizontalKinds[0]?.names).not.toBe(facts.seatMatrix?.horizontalKinds[0]?.names);
    expect(view.posts[0]?.cells.UR.horizontal).not.toBe(
      facts.seatMatrix?.posts[0]?.vertical.UR.horizontal,
    );
    expect(() => {
      const [first] = view.posts;
      if (first === undefined) {
        throw new Error('no post');
      }
      first.names.en = 'changed';
      first.cells.UR.seats = 1;
      first.cells.UR.horizontal.exsm = 9;
      const split = view.posts[1]?.cells.UR.byGender;
      if (split) {
        split.F = 0;
      }
      const [kind] = view.horizontalKinds;
      if (kind) {
        kind.names.bn = 'changed';
      }
    }).not.toThrow();
    expect(facts.posts?.[0]?.names.en).toBe('Sub-Inspector');
    expect(facts.seatMatrix?.posts[0]?.vertical.UR.seats).toBe(40);
  });

  it('TC-R1-11-31 SP1 (posts only) and K1 (no seat matrix) give null', () => {
    expect(seatMatrixView(loaded(postsOnlyEdit))).toBeNull();
    expect(seatMatrixView(loaded(() => undefined))).toBeNull();
  });
});
